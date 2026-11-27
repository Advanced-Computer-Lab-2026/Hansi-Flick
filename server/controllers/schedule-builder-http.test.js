import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { after, before, test } from 'node:test'
import jwt from 'jsonwebtoken'
import mongoose from 'mongoose'
import {
  AcademicRecord,
  CourseOffering,
  ExtraHoursRequest,
  MandatoryRemovalRequest,
  Slot,
  StudentSchedule,
  Term,
  User,
} from '../models/index.js'
import {
  ACCOUNT_STATUS,
  COURSE_RECORD_STATUS,
  COURSE_TYPES,
  MAJORS,
  PUBLICATION_STATUS,
  REQUEST_DECISION,
  ROLES,
  SCHEDULE_STATUS,
  SEASONS,
  EXTRA_HOURS_DECISION,
  SETTLEMENT_STATUS,
} from '../constants/index.js'

process.env.NODE_ENV = 'test'
process.env.MONGO_URI = 'mongodb://127.0.0.1/unused-builder-test'
process.env.MONGO_DB = 'unused-builder-test'
process.env.JWT_SECRET = randomBytes(32).toString('hex')
const { default: app } = await import('../app.js')
const { AUTH_COOKIE } = await import('../utils/auth-cookie.js')
let server, root
before(async () => {
  await new Promise((resolve, reject) => {
    server = app.listen(0, '127.0.0.1', (error) => (error ? reject(error) : resolve()))
  })
  root = `http://127.0.0.1:${server.address().port}/api/schedule-builder`
})
after(async () => {
  await new Promise((resolve) => server.close(resolve))
})
const id = () => new mongoose.Types.ObjectId()
function query(value) {
  return {
    session: () => query(value),
    select: () => query(value),
    sort: () => query(value),
    populate: () => query(value),
    lean: async () => value,
    then: (resolve, reject) => Promise.resolve(value).then(resolve, reject),
  }
}
function fixture(t) {
  const advisor = {
    _id: id(),
    role: ROLES.ADVISOR,
    accountStatus: ACCOUNT_STATUS.ACTIVE,
    inAdvisingSystem: true,
  }
  const other = { ...advisor, _id: id() }
  const coordinator = { _id: id(), role: ROLES.COORDINATOR, accountStatus: ACCOUNT_STATUS.ACTIVE }
  const student = {
    _id: id(),
    role: ROLES.ADVISING_STUDENT,
    fullName: 'Builder test',
    studentId: '71-74001',
    assignedAdvisor: advisor._id,
    currentSemester: 5,
    gpa: 2,
    major: MAJORS.CSEN,
    accountStatus: ACCOUNT_STATUS.ACTIVE,
  }
  const term = {
    _id: id(),
    season: SEASONS.WINTER,
    academicYear: '2026/2027',
    increment() {},
    async save() {},
  }
  const courses = [8, 6, 4].map((creditHours, i) => ({
    _id: id(),
    code: `CSEN ${301 + i}`,
    name: 'Test course',
    creditHours,
    courseType: COURSE_TYPES.CORE,
    prerequisites: [],
    curriculum: [{ major: MAJORS.CSEN, semester: 3 }],
    offeringSeasons: [SEASONS.WINTER],
  }))
  const offerings = courses.map((course) => ({
    _id: id(),
    course,
    term: term._id,
    publicationStatus: PUBLICATION_STATUS.PUBLISHED,
    eligibleGroups: [{ major: MAJORS.CSEN, semester: 3 }],
  }))
  const records = [{ course: courses[0], status: COURSE_RECORD_STATUS.FAILED }]
  const removals = [],
    requests = []
  const slot = { _id: id(), offering: offerings[1]._id, assignedCount: 1 }
  const schedule = {
    _id: id(),
    status: SCHEDULE_STATUS.DRAFT,
    version: 1,
    __v: 0,
    updatedAt: new Date(),
    entries: [
      { course: courses[0], offering: offerings[0]._id, slots: [], isMandatory: true },
      { course: courses[1], offering: offerings[1]._id, slots: [slot._id], isMandatory: false },
    ],
    async populate() {
      for (const entry of this.entries)
        entry.course = courses.find(
          (course) => String(course._id) === String(entry.course?._id ?? entry.course),
        )
      return this
    },
    increment() {
      this.__v += 1
    },
    async save() {
      this.updatedAt = new Date()
      return this
    },
  }
  const users = [advisor, other, coordinator, student]
  t.mock.method(User, 'findById', (value) =>
    query(users.find((user) => String(user._id) === String(value))),
  )
  t.mock.method(User, 'findOne', () => query(student))
  t.mock.method(User, 'find', (filter) =>
    query(
      filter.assignedAdvisor && String(filter.assignedAdvisor) !== String(advisor._id)
        ? []
        : [student],
    ),
  )
  t.mock.method(Term, 'findById', () => query(term))
  t.mock.method(Term, 'findCurrent', async () => term)
  t.mock.method(Term, 'find', () => query([term]))
  t.mock.method(StudentSchedule, 'findOne', () => query(schedule))
  t.mock.method(AcademicRecord, 'find', () => query(records))
  t.mock.method(MandatoryRemovalRequest, 'find', () =>
    query(removals.filter((r) => r.status === REQUEST_DECISION.APPROVED)),
  )
  t.mock.method(CourseOffering, 'find', () => query(offerings))
  t.mock.method(ExtraHoursRequest, 'find', () =>
    query(
      requests.filter(
        (r) =>
          r.decision === EXTRA_HOURS_DECISION.APPROVED &&
          [SETTLEMENT_STATUS.PAID, SETTLEMENT_STATUS.DEFERRED_TO_NEXT_INSTALLMENT].includes(
            r.settlementStatus,
          ),
      ),
    ),
  )
  t.mock.method(Slot, 'updateOne', async () => {
    if (slot.assignedCount <= 0) return { modifiedCount: 0 }
    slot.assignedCount -= 1
    return { modifiedCount: 1 }
  })
  t.mock.method(mongoose, 'startSession', async () => ({
    async withTransaction(work) {
      const before = {
        entries: schedule.entries,
        updatedAt: schedule.updatedAt,
        revision: schedule.__v,
        count: slot.assignedCount,
      }
      try {
        await work()
      } catch (error) {
        schedule.entries = before.entries
        schedule.updatedAt = before.updatedAt
        schedule.__v = before.revision
        slot.assignedCount = before.count
        throw error
      }
    },
    async endSession() {},
  }))
  async function call(user = advisor, method = 'GET', body, path = `/students/${student._id}`) {
    const cookie = user
      ? `${AUTH_COOKIE}=${jwt.sign({}, process.env.JWT_SECRET, { subject: String(user._id) })}`
      : ''
    const res = await fetch(root + path, {
      method,
      headers: { cookie, 'content-type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    })
    return { status: res.status, body: await res.json() }
  }
  const save = (data, ids, user = advisor) =>
    call(
      user,
      'PUT',
      { term: String(term._id), revision: data.revision, optionalOfferingIds: ids.map(String) },
      `/students/${student._id}/draft`,
    )
  return {
    advisor,
    other,
    coordinator,
    student,
    term,
    courses,
    offerings,
    records,
    requests,
    removals,
    slot,
    schedule,
    call,
    save,
  }
}

test('71/73/74: real API adds an eligible course, preserves assigned slots and reloads incomplete draft with correct totals', async (t) => {
  const f = fixture(t),
    loaded = await f.call()
  assert.equal(loaded.status, 200)
  const saved = await f.save(loaded.body.data, [f.offerings[1]._id, f.offerings[2]._id])
  assert.equal(saved.status, 200)
  assert.equal(saved.body.data.schedule.status, SCHEDULE_STATUS.DRAFT)
  assert.deepEqual(saved.body.data.credits, { selected: 18, allowed: 30, extra: 0, remaining: 12 })
  assert.equal(saved.body.data.schedule.entries[1].slots.length, 1)
  assert.deepEqual(saved.body.data.schedule.entries[2].slots, [])
  const reload = await f.call()
  assert.equal(reload.body.data.schedule.entries.length, 3)
  assert.equal(f.slot.assignedCount, 1)
  assert.equal(f.schedule.version, 1)
})

test('72: removal releases the selected course seat and preserves mandatory courses', async (t) => {
  const f = fixture(t),
    loaded = await f.call()
  const removed = await f.save(loaded.body.data, [])
  assert.equal(removed.status, 200)
  assert.equal(f.slot.assignedCount, 0)
  assert.equal(removed.body.data.schedule.entries.length, 1)
  assert.equal(removed.body.data.schedule.entries[0].isMandatory, true)
})

test('74: reject a stale save after another edit', async (t) => {
  const f = fixture(t),
    loaded = await f.call()
  assert.equal((await f.save(loaded.body.data, [])).status, 200)
  assert.equal((await f.save(loaded.body.data, [f.offerings[1]._id])).status, 409)
  assert.equal(f.slot.assignedCount, 0)
})

test('registered student directory restricts Advisors to their assignments', async (t) => {
  const f = fixture(t)
  assert.equal(
    (await f.call(f.advisor, 'GET', undefined, '/students')).body.data.students.length,
    1,
  )
  assert.equal((await f.call(f.other, 'GET', undefined, '/students')).body.data.students.length, 0)
  assert.equal(
    (await f.call(f.coordinator, 'GET', undefined, '/students')).body.data.students.length,
    1,
  )
})

test('saving an incomplete draft remains allowed; missing mandatory courses block new additions', async (t) => {
  const f = fixture(t)
  f.schedule.entries = []
  const loaded = await f.call()
  assert.equal((await f.save(loaded.body.data, [f.offerings[2]._id])).status, 409)
  assert.equal((await f.save(loaded.body.data, [])).status, 200)
})

test('a failed course without a term offering does not block adding other courses', async (t) => {
  const f = fixture(t)
  f.schedule.entries = []
  f.offerings.shift()
  const loaded = await f.call()
  assert.equal(loaded.body.data.additionBlockedReason, null)
  assert.equal((await f.save(loaded.body.data, [f.offerings[1]._id])).status, 200)
})

test('eligibility is rechecked on save, including publication, prerequisites and term', async (t) => {
  const f = fixture(t),
    loaded = await f.call()
  f.offerings[2].publicationStatus = PUBLICATION_STATUS.DRAFT
  assert.equal(
    (await f.save(loaded.body.data, [f.offerings[1]._id, f.offerings[2]._id])).status,
    409,
  )
  f.offerings[2].publicationStatus = PUBLICATION_STATUS.PUBLISHED
  f.courses[2].prerequisites = [id()]
  assert.equal(
    (await f.save(loaded.body.data, [f.offerings[1]._id, f.offerings[2]._id])).status,
    409,
  )
  assert.equal(f.schedule.entries.length, 2)
})

test('credit enforcement uses GPA probation and counts only activated, course-specific extra hours', async (t) => {
  const f = fixture(t)
  f.courses[2].creditHours = 20
  let loaded = await f.call()
  assert.equal(
    (await f.save(loaded.body.data, [f.offerings[1]._id, f.offerings[2]._id])).status,
    409,
  )
  f.requests.push({
    _id: id(),
    decision: EXTRA_HOURS_DECISION.APPROVED,
    settlementStatus: SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE,
    items: [{ course: f.courses[2]._id, creditHours: 4 }],
  })
  assert.equal((await f.call()).body.data.activatedExtraHours, 0)
  f.requests[0].settlementStatus = SETTLEMENT_STATUS.PAID
  assert.equal((await f.call()).body.data.activatedExtraHours, 4)
  f.student.gpa = 3.7
  loaded = await f.call()
  assert.equal(loaded.body.data.allowance, 23)
  assert.equal(loaded.body.data.activatedExtraHours, 0)
  assert.equal(
    (await f.save(loaded.body.data, [f.offerings[1]._id, f.offerings[2]._id])).status,
    409,
  )
})

test('failed seat release rolls back the schedule; protected status and roles cannot edit', async (t) => {
  const f = fixture(t),
    loaded = await f.call()
  f.slot.assignedCount = 0
  assert.equal((await f.save(loaded.body.data, [])).status, 409)
  assert.equal(f.schedule.entries.length, 2)
  assert.equal((await f.call(null)).status, 401)
  assert.equal((await f.call(f.student)).status, 403)
  assert.equal((await f.save(loaded.body.data, [], f.other)).status, 403)
  f.schedule.status = SCHEDULE_STATUS.PROCESSED
  assert.equal((await f.save((await f.call()).body.data, [])).status, 409)
})
