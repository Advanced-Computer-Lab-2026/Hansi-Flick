import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { after, before, beforeEach, mock, test } from 'node:test'
import jwt from 'jsonwebtoken'
import mongoose from 'mongoose'
import {
  ACCOUNT_STATUS,
  ADVISING_WORKFLOW_STATUS,
  DAYS,
  PREFERENCE_CATEGORIES,
  ROLES,
  SCHEDULE_STATUS,
  SEASONS,
} from '../constants/index.js'
import {
  ExtraHoursRequest,
  MandatoryRemovalRequest,
  Preference,
  SlotChangeRequest,
  StudentSchedule,
  Term,
  User,
} from '../models/index.js'
import { MESSAGES } from '../services/draft-schedule.service.js'

// Req 62 (Mohy). Real Express app, routes, authenticate and requireRole; the Mongoose
// boundary is stubbed, so no database is used. This cannot prove the double-click
// race (that runs against the real server on acl_mohy); it proves the 11000 mapping.
process.env.NODE_ENV = 'test'
process.env.MONGO_URI = 'mongodb://127.0.0.1/unused-req62-test'
process.env.MONGO_DB = 'unused-req62-test'
process.env.JWT_SECRET = randomBytes(32).toString('hex')
const { default: app } = await import('../app.js')

const id = () => new mongoose.Types.ObjectId()
const SENSITIVE = ['email', 'passwordHash', 'passwordChangedAt', 'token']

// ---- Fixtures ----
const users = new Map()
const addUser = (user) => {
  // Every stub user carries sensitive fields so a leak would show in responses.
  const full = {
    accountStatus: ACCOUNT_STATUS.ACTIVE,
    email: `${user.role}-${user._id}@guc.edu.eg`,
    passwordHash: '$2b$10$not-a-real-hash',
    fullName: `${user.role} user`,
    ...user,
  }
  users.set(String(full._id), full)
  return full
}
const advisor = addUser({ _id: id(), role: ROLES.ADVISOR, inAdvisingSystem: true })
const otherAdvisor = addUser({ _id: id(), role: ROLES.ADVISOR, inAdvisingSystem: true })
const removedAdvisor = addUser({ _id: id(), role: ROLES.ADVISOR, inAdvisingSystem: false })
const coordinator = addUser({ _id: id(), role: ROLES.COORDINATOR })
const administrator = addUser({ _id: id(), role: ROLES.ADMINISTRATOR })
const advisingStudentUser = addUser({ _id: id(), role: ROLES.ADVISING_STUDENT })
const normalStudentUser = addUser({ _id: id(), role: ROLES.NORMAL_STUDENT })

const advisingStudent = (overrides = {}) =>
  addUser({
    _id: id(),
    role: ROLES.ADVISING_STUDENT,
    studentId: '62-10001',
    assignedAdvisor: advisor._id,
    ...overrides,
  })
const withPrefs = advisingStudent({ fullName: 'Req 62 With preferences' })
const noPrefs = advisingStudent({ fullName: 'Req 62 No preferences' })
const unassigned = advisingStudent({ fullName: 'Req 62 Unassigned', assignedAdvisor: undefined })
const deactivated = advisingStudent({ accountStatus: ACCOUNT_STATUS.INACTIVE })
const normalStudent = addUser({ _id: id(), role: ROLES.NORMAL_STUDENT, studentId: '62-10005' })

// Term dates are far from today so these tests never depend on the wall clock.
const currentTerm = {
  _id: id(),
  academicYear: '2026/2027',
  season: SEASONS.WINTER,
  termStart: new Date('2026-09-01'),
  termEnd: new Date('2099-01-31'),
  advisingDeadline: new Date('2020-01-01'), // passed: B4 says it doesn't block
}
const endedTerm = {
  _id: id(),
  academicYear: '2019/2020',
  season: SEASONS.SPRING,
  termStart: new Date('2020-02-01'),
  termEnd: new Date('2020-06-30'),
}
const terms = new Map([currentTerm, endedTerm].map((t) => [String(t._id), t]))
let currentTermOverride

const priorities = [
  PREFERENCE_CATEGORIES.DESIRED_DAYS_OFF,
  PREFERENCE_CATEGORIES.AVOIDED_TIME_RANGES,
  PREFERENCE_CATEGORIES.PREFERRED_GROUPS,
  PREFERENCE_CATEGORIES.PREFERRED_DAYS,
]
const preferenceDoc = Object.freeze({
  _id: id(),
  student: withPrefs._id,
  term: currentTerm._id,
  preferredDays: [DAYS.SUNDAY, DAYS.TUESDAY],
  desiredDaysOff: [DAYS.THURSDAY],
  avoidedTimeRanges: [{ day: DAYS.WEDNESDAY, startTime: '15:45', endTime: '17:15' }],
  preferredGroups: [3, 1],
  priorities: Object.freeze([...priorities]),
  note: 'Prefers mornings',
  updatedAt: new Date('2026-11-01T09:30:00Z'),
})

let schedules // key `${student}:${term}` -> stored schedule
let createCalls
let createImpl
const key = (student, term) => `${student}:${term}`

// A thenable query stub supporting the chain methods used by auth and the service.
const query = (result) => {
  const chain = {
    select: () => chain,
    populate: () => chain,
    lean: () => chain,
    sort: () => chain,
    then: (resolve, reject) => Promise.resolve(result).then(resolve, reject),
  }
  return chain
}

let server
let baseUrl
before(async () => {
  mock.method(User, 'findById', (userId) => query(users.get(String(userId)) ?? null))
  for (const model of [ExtraHoursRequest, MandatoryRemovalRequest, SlotChangeRequest]) {
    mock.method(model, 'find', () => query([]))
  }
  mock.method(Term, 'find', () => query([]))
  mock.method(Term, 'findById', (termId) => query(terms.get(String(termId)) ?? null))
  mock.method(Term, 'findCurrent', async () =>
    currentTermOverride === undefined ? currentTerm : currentTermOverride,
  )
  mock.method(StudentSchedule, 'findOne', (filter) => {
    const stored = schedules.get(key(filter.student, filter.term)) ?? null
    if (!stored) return query(null)
    const createdBy = users.get(String(stored.createdBy))
    // Mirrors .populate('createdBy', 'fullName role').
    return query({
      ...stored,
      createdBy: createdBy
        ? { _id: createdBy._id, fullName: createdBy.fullName, role: createdBy.role }
        : stored.createdBy,
    })
  })
  mock.method(StudentSchedule, 'create', async (doc) => createImpl(doc))
  mock.method(Preference, 'findOne', (filter) =>
    query(
      String(filter.student) === String(withPrefs._id) &&
        String(filter.term) === String(currentTerm._id)
        ? preferenceDoc
        : null,
    ),
  )
  server = app.listen(0, '127.0.0.1')
  await new Promise((resolve, reject) => {
    server.once('listening', resolve)
    server.once('error', reject)
  })
  baseUrl = `http://127.0.0.1:${server.address().port}`
})

after(async () => {
  mock.restoreAll()
  if (server) await new Promise((resolve) => server.close(resolve))
})

beforeEach(() => {
  schedules = new Map()
  createCalls = []
  currentTermOverride = undefined
  createImpl = async (doc) => {
    createCalls.push(doc)
    // Run the real schema validation on what the service would save.
    await new StudentSchedule(doc).validate()
    if (schedules.has(key(doc.student, doc.term))) {
      throw Object.assign(new Error('E11000 duplicate key'), { code: 11000 })
    }
    const stored = {
      _id: id(),
      version: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
      ...doc,
    }
    schedules.set(key(doc.student, doc.term), stored)
    return stored
  }
})

async function call(method, studentId, { user, body, search = '', headers = {} } = {}) {
  const token = user && jwt.sign({ sub: String(user._id) }, process.env.JWT_SECRET)
  const response = await fetch(`${baseUrl}/api/students/${studentId}/draft-schedule${search}`, {
    method,
    headers: {
      ...(token ? { Cookie: `token=${token}` } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  const json = await response.json()
  const text = JSON.stringify(json)
  for (const field of SENSITIVE) assert.equal(text.includes(field), false, `${field} leaked`)
  return { status: response.status, body: json }
}
const post = (studentId, options) => call('POST', studentId, options)
const get = (studentId, options) => call('GET', studentId, options)
const seedSchedule = (student, status, extra = {}) =>
  schedules.set(key(student._id, currentTerm._id), {
    _id: id(),
    student: student._id,
    term: currentTerm._id,
    status,
    entries: [],
    version: 1,
    createdBy: advisor._id,
    ...extra,
  })

// ---- Happy path ----

test('the assigned Advisor creates an empty draft → 201', async () => {
  const { status, body } = await post(noPrefs._id, { user: advisor })
  assert.equal(status, 201)
  assert.equal(body.success, true)
  assert.equal(body.message, MESSAGES.CREATED)
  const { schedule, term, student, workflow } = body.data
  assert.equal(schedule.status, SCHEDULE_STATUS.DRAFT)
  assert.deepEqual(schedule.entries, [])
  assert.equal(schedule.student, String(noPrefs._id))
  assert.equal(schedule.term, String(currentTerm._id))
  assert.equal(schedule.createdBy._id, String(advisor._id))
  assert.deepEqual(Object.keys(schedule.createdBy).sort(), ['_id', 'fullName', 'role'])
  assert.equal(term.academicYear, '2026/2027')
  assert.equal(term.season, SEASONS.WINTER)
  assert.equal(student.studentId, '62-10001')
  // Workflow status comes from getWorkflowStatus, derived from the draft (req 59).
  assert.equal(workflow.status, ADVISING_WORKFLOW_STATUS.DRAFT)
  assert.equal(createCalls.length, 1)
  assert.equal(schedules.size, 1)
})

test('a Coordinator creates → 201, including for a student with no assigned Advisor', async () => {
  for (const student of [noPrefs, unassigned]) {
    const { status, body } = await post(student._id, { user: coordinator })
    assert.equal(status, 201)
    assert.equal(body.data.schedule.createdBy._id, String(coordinator._id))
  }
  assert.equal(schedules.size, 2)
})

test('a deactivated advising student may receive a draft (B8)', async () => {
  const { status } = await post(deactivated._id, { user: advisor })
  assert.equal(status, 201)
})

test('only `term` is read from the body; status, entries, createdBy etc. are ignored', async () => {
  const { status, body } = await post(noPrefs._id, {
    user: advisor,
    body: {
      status: SCHEDULE_STATUS.PROCESSED,
      entries: [{ course: String(id()), offering: String(id()) }],
      createdBy: String(otherAdvisor._id),
      student: String(withPrefs._id),
      version: 9,
      bachelorProject: { season: SEASONS.SPRING },
    },
  })
  assert.equal(status, 201)
  assert.equal(body.data.schedule.status, SCHEDULE_STATUS.DRAFT)
  assert.deepEqual(body.data.schedule.entries, [])
  assert.equal(body.data.schedule.createdBy._id, String(advisor._id))
  assert.equal(body.data.schedule.student, String(noPrefs._id))
  assert.equal(body.data.schedule.version, 1)
  assert.deepEqual(Object.keys(createCalls[0]).sort(), [
    'createdBy',
    'entries',
    'status',
    'student',
    'term',
  ])
})

test('an explicit term in the body is used', async () => {
  const otherTerm = {
    ...currentTerm,
    _id: id(),
    academicYear: '2027/2028',
    termEnd: new Date('2099-06-30'),
  }
  terms.set(String(otherTerm._id), otherTerm)
  const { status, body } = await post(noPrefs._id, {
    user: advisor,
    body: { term: String(otherTerm._id) },
  })
  assert.equal(status, 201)
  assert.equal(body.data.term._id, String(otherTerm._id))
  terms.delete(String(otherTerm._id))
})

// ---- Preferences ----

test('preferences are returned in priority order with the last update time', async () => {
  const { status, body } = await post(withPrefs._id, { user: advisor })
  assert.equal(status, 201)
  assert.equal(body.data.preferencesSubmitted, true)
  assert.deepEqual(body.data.preference.priorities, priorities)
  assert.equal(body.data.preference.updatedAt, preferenceDoc.updatedAt.toISOString())
  assert.equal(body.data.preference.note, 'Prefers mornings')
  // Creating the draft did not change the stored preferences (frozen fixture).
  assert.deepEqual([...preferenceDoc.priorities], priorities)
})

test('no preferences → still created, preference null, preferencesSubmitted false', async () => {
  const { status, body } = await post(noPrefs._id, { user: advisor })
  assert.equal(status, 201)
  assert.equal(body.data.preference, null)
  assert.equal(body.data.preferencesSubmitted, false)
})

test('creating a draft never writes to Preference', async () => {
  const save = mock.method(Preference.prototype, 'save')
  const update = mock.method(Preference, 'updateOne')
  await post(withPrefs._id, { user: advisor })
  assert.equal(save.mock.callCount(), 0)
  assert.equal(update.mock.callCount(), 0)
  save.mock.restore()
  update.mock.restore()
})

// ---- Duplicates (B1) ----

test('a second create for the same term → 409 and still one schedule', async () => {
  assert.equal((await post(noPrefs._id, { user: advisor })).status, 201)
  const { status, body } = await post(noPrefs._id, { user: advisor })
  assert.equal(status, 409)
  assert.equal(body.success, false)
  assert.equal(body.message, MESSAGES.ALREADY_EXISTS)
  assert.equal(schedules.size, 1)
})

for (const [label, status, extra] of [
  ['readyForStudentReview', SCHEDULE_STATUS.READY_FOR_STUDENT_REVIEW, {}],
  ['processed', SCHEDULE_STATUS.PROCESSED, {}],
  [
    'reopened draft',
    SCHEDULE_STATUS.DRAFT,
    { reopenedAt: new Date(), reopenReason: 'Lab clash', version: 2 },
  ],
]) {
  test(`an existing ${label} schedule → 409`, async () => {
    seedSchedule(noPrefs, status, extra)
    const res = await post(noPrefs._id, { user: coordinator })
    assert.equal(res.status, 409)
    assert.equal(res.body.message, MESSAGES.ALREADY_EXISTS)
    assert.equal(createCalls.length, 0)
  })
}

test('a duplicate-key error from the unique index → the same clear 409', async () => {
  createImpl = async () => {
    throw Object.assign(new Error('E11000 duplicate key'), { code: 11000 })
  }
  const { status, body } = await post(noPrefs._id, { user: advisor })
  assert.equal(status, 409)
  assert.equal(body.message, MESSAGES.ALREADY_EXISTS)
})

// ---- Wrong student / term ----

test('a normal student → 404 "Advising student not found" (B2)', async () => {
  const { status, body } = await post(normalStudent._id, { user: coordinator })
  assert.equal(status, 404)
  assert.equal(body.message, MESSAGES.STUDENT_NOT_FOUND)
})

test('nonexistent student → 404, malformed → 400', async () => {
  assert.equal((await post(id(), { user: advisor })).status, 404)
  const { status, body } = await post('not-an-id', { user: advisor })
  assert.equal(status, 400)
  assert.equal(body.message, MESSAGES.INVALID_STUDENT)
})

test('POST term: malformed → 400, nonexistent → 404, ended → 400, non-string → 400', async () => {
  const malformed = await post(noPrefs._id, { user: advisor, body: { term: 'bad' } })
  assert.equal(malformed.status, 400)
  assert.equal(malformed.body.message, MESSAGES.INVALID_TERM)
  const missing = await post(noPrefs._id, { user: advisor, body: { term: String(id()) } })
  assert.equal(missing.status, 404)
  assert.equal(missing.body.message, MESSAGES.TERM_NOT_FOUND)
  const ended = await post(noPrefs._id, { user: advisor, body: { term: String(endedTerm._id) } })
  assert.equal(ended.status, 400)
  assert.equal(ended.body.message, MESSAGES.TERM_ENDED)
  const nonString = await post(noPrefs._id, { user: advisor, body: { term: { $ne: null } } })
  assert.equal(nonString.status, 400)
  assert.equal(nonString.body.message, MESSAGES.INVALID_TERM)
  assert.equal(createCalls.length, 0)
})

test('the current-term fallback returning an ended term → 400 (B9)', async () => {
  currentTermOverride = endedTerm
  const { status, body } = await post(noPrefs._id, { user: advisor })
  assert.equal(status, 400)
  assert.equal(body.message, MESSAGES.TERM_ENDED)
})

test('`now` from the body, query or headers has no effect', async () => {
  const ended = String(endedTerm._id)
  for (const options of [
    { body: { term: ended, now: '2020-01-01T00:00:00Z' } },
    { body: { term: ended }, search: '?now=2020-01-01T00:00:00Z' },
    { body: { term: ended }, headers: { 'X-Now': '2020-01-01T00:00:00Z', Now: '2020-01-01' } },
  ]) {
    const { status, body } = await post(noPrefs._id, { user: advisor, ...options })
    assert.equal(status, 400)
    assert.equal(body.message, MESSAGES.TERM_ENDED)
  }
  // And a "future" now doesn't end a running term.
  const ok = await post(noPrefs._id, { user: advisor, body: { now: '2100-01-01T00:00:00Z' } })
  assert.equal(ok.status, 201)
})

// ---- Access ----

test('no token → 401', async () => {
  assert.equal((await post(noPrefs._id)).status, 401)
  assert.equal((await get(noPrefs._id)).status, 401)
})

test('students and the Administrator → 403 on POST and GET (B6)', async () => {
  for (const user of [advisingStudentUser, normalStudentUser, administrator]) {
    assert.equal((await post(noPrefs._id, { user })).status, 403)
    assert.equal((await get(noPrefs._id, { user })).status, 403)
  }
  assert.equal(createCalls.length, 0)
})

test('a removed Advisor → 403', async () => {
  const { status, body } = await post(noPrefs._id, { user: removedAdvisor })
  assert.equal(status, 403)
  assert.equal(body.message, 'You are no longer in the advising system')
})

test('another Advisor → 403 with the clear message (B10)', async () => {
  const { status, body } = await post(noPrefs._id, { user: otherAdvisor })
  assert.equal(status, 403)
  assert.equal(body.message, MESSAGES.NOT_ASSIGNED_ADVISOR)
  assert.equal(createCalls.length, 0)
})

test('any Advisor on a student with no assigned Advisor → 403 (B10)', async () => {
  for (const user of [advisor, otherAdvisor]) {
    const { status, body } = await post(unassigned._id, { user })
    assert.equal(status, 403)
    assert.equal(body.message, MESSAGES.NO_ASSIGNED_ADVISOR)
  }
})

// ---- GET ----

test('GET: any Advisor may view; canCreate explains who may create', async () => {
  const mine = await get(withPrefs._id, { user: advisor })
  assert.equal(mine.status, 200)
  assert.deepEqual(mine.body.data.canCreate, { allowed: true, reason: null })
  assert.equal(mine.body.data.schedule, null)
  assert.deepEqual(mine.body.data.preference.priorities, priorities)
  const other = await get(withPrefs._id, { user: otherAdvisor })
  assert.equal(other.status, 200)
  assert.deepEqual(other.body.data.canCreate, {
    allowed: false,
    reason: MESSAGES.NOT_ASSIGNED_ADVISOR,
  })
  const unassignedView = await get(unassigned._id, { user: advisor })
  assert.equal(unassignedView.body.data.canCreate.reason, MESSAGES.NO_ASSIGNED_ADVISOR)
  assert.equal((await get(unassigned._id, { user: coordinator })).body.data.canCreate.allowed, true)
})

test('GET after creating returns the draft and "already exists"', async () => {
  await post(noPrefs._id, { user: advisor })
  const { status, body } = await get(noPrefs._id, { user: advisor })
  assert.equal(status, 200)
  assert.equal(body.data.schedule.status, SCHEDULE_STATUS.DRAFT)
  assert.equal(body.data.preferencesSubmitted, false)
  assert.deepEqual(body.data.canCreate, { allowed: false, reason: MESSAGES.ALREADY_EXISTS })
})

test('GET ?term=: malformed → 400, nonexistent → 404', async () => {
  const malformed = await get(noPrefs._id, { user: advisor, search: '?term=bad' })
  assert.equal(malformed.status, 400)
  assert.equal(malformed.body.message, MESSAGES.INVALID_TERM)
  const missing = await get(noPrefs._id, { user: advisor, search: `?term=${id()}` })
  assert.equal(missing.status, 404)
  assert.equal(missing.body.message, MESSAGES.TERM_NOT_FOUND)
  // Repeated ?term= arrives as an array: rejected, not passed on to the query.
  const repeated = await get(noPrefs._id, {
    user: advisor,
    search: `?term=${currentTerm._id}&term=${currentTerm._id}`,
  })
  assert.equal(repeated.status, 400)
})

test('GET for an ended term → 200 with the schedule (or null) and canCreate false (B9)', async () => {
  const search = `?term=${endedTerm._id}`
  const empty = await get(noPrefs._id, { user: advisor, search })
  assert.equal(empty.status, 200)
  assert.equal(empty.body.data.schedule, null)
  assert.deepEqual(empty.body.data.canCreate, { allowed: false, reason: MESSAGES.TERM_ENDED })

  schedules.set(key(noPrefs._id, endedTerm._id), {
    _id: id(),
    student: noPrefs._id,
    term: endedTerm._id,
    status: SCHEDULE_STATUS.PROCESSED,
    entries: [],
    version: 1,
    createdBy: advisor._id,
  })
  const existing = await get(noPrefs._id, { user: advisor, search })
  assert.equal(existing.status, 200)
  assert.equal(existing.body.data.schedule.status, SCHEDULE_STATUS.PROCESSED)
  assert.deepEqual(existing.body.data.canCreate, { allowed: false, reason: MESSAGES.TERM_ENDED })
})

test('GET: normal student → 404, malformed ID → 400', async () => {
  assert.equal((await get(normalStudent._id, { user: coordinator })).status, 404)
  assert.equal((await get('bad', { user: coordinator })).status, 400)
})

test('GET a reopened schedule returns its reopen date and reason (F1)', async () => {
  const reopenedAt = new Date('2026-10-12T10:00:00Z')
  seedSchedule(noPrefs, SCHEDULE_STATUS.DRAFT, {
    reopenedAt,
    reopenReason: 'Lab clash',
    version: 2,
  })
  const { status, body } = await get(noPrefs._id, { user: advisor })
  assert.equal(status, 200)
  assert.equal(body.data.schedule.status, SCHEDULE_STATUS.DRAFT)
  assert.equal(body.data.schedule.reopenedAt, reopenedAt.toISOString())
  assert.equal(body.data.schedule.reopenReason, 'Lab clash')
  assert.equal(body.data.canCreate.allowed, false)
})

test('a new draft is not reopened', async () => {
  const { body } = await post(noPrefs._id, { user: advisor })
  assert.equal(body.data.schedule.reopenedAt, null)
  assert.equal(body.data.schedule.reopenReason, null)
})
