import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { after, before, beforeEach, mock, test } from 'node:test'
import jwt from 'jsonwebtoken'
import mongoose from 'mongoose'
import {
  ACCOUNT_STATUS,
  COURSE_RECORD_STATUS,
  EXTRA_HOURS_DECISION,
  PUBLICATION_STATUS,
  REQUEST_DECISION,
  ROLES,
  SCHEDULE_STATUS,
  SEASONS,
} from '../constants/index.js'
import {
  AcademicRecord,
  CourseOffering,
  ExtraHoursRequest,
  MandatoryRemovalRequest,
  StudentSchedule,
  Term,
  User,
} from '../models/index.js'
import { MESSAGES } from '../services/mandatory-courses.service.js'

// Req 63 (Mohy). Real Express app, routes, authenticate and requireRole; the Mongoose
// boundary is stubbed, so no database is used. Saves go through a stub save() that
// runs the real StudentSchedule validation.
process.env.NODE_ENV = 'test'
process.env.MONGO_URI = 'mongodb://127.0.0.1/unused-req63-test'
process.env.MONGO_DB = 'unused-req63-test'
process.env.JWT_SECRET = randomBytes(32).toString('hex')
const { default: app } = await import('../app.js')

const id = () => new mongoose.Types.ObjectId()
const SENSITIVE = ['email', 'passwordHash', 'passwordChangedAt', 'token', 'gpa']
const { FAILED, PASSED, UNATTENDED } = COURSE_RECORD_STATUS

// ---- Users ----
const users = new Map()
const addUser = (user) => {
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
const studentUser = addUser({ _id: id(), role: ROLES.ADVISING_STUDENT, studentId: '63-10099' })
const normalStudentUser = addUser({ _id: id(), role: ROLES.NORMAL_STUDENT })

const advising = (overrides) =>
  addUser({
    _id: id(),
    role: ROLES.ADVISING_STUDENT,
    studentId: '63-10001',
    assignedAdvisor: advisor._id,
    currentSemester: 7, // 28 hours
    gpa: 2.4,
    ...overrides,
  })
const fits = advising({ fullName: 'Req 63 Fits' })
const probation = advising({ fullName: 'Req 63 Probation', currentSemester: 3, gpa: 3.8 }) // 26
const semester2 = advising({ fullName: 'Req 63 Semester 2', currentSemester: 2 })
const unassigned = advising({ fullName: 'Req 63 Unassigned', assignedAdvisor: undefined })
const noDraft = advising({ fullName: 'Req 63 No draft' })
const normalStudent = addUser({ _id: id(), role: ROLES.NORMAL_STUDENT, studentId: '63-10005' })

// ---- Term, courses, offerings ----
const currentTerm = {
  _id: id(),
  academicYear: '2026/2027',
  season: SEASONS.WINTER,
  termStart: new Date('2026-09-01'),
  termEnd: new Date('2099-01-31'),
}
const terms = new Map([[String(currentTerm._id), currentTerm]])

// Catalogue seasons as base.js sets them: odd semesters in winter, even in spring.
const course = (code, creditHours, offeringSeasons = [SEASONS.WINTER]) => ({
  _id: id(),
  code,
  name: `${code} name`,
  creditHours,
  offeringSeasons,
})
const c701 = course('CSEN 701', 5)
const c702 = course('CSEN 702', 5)
const c703 = course('CSEN 703', 4)
const d502 = course('DMET 502', 6)
const c901 = course('CSEN 901', 4)
const c903 = course('CSEN 903', 4)
const d901 = course('DMET 901', 4)
const m103 = course('MATH 103', 8) // no offering
const c501 = course('CSEN 501', 6) // unpublished offering
const c704 = course('CSEN 704', 4) // a non-mandatory course already in drafts
const c602 = course('CSEN 602', 4, [SEASONS.SPRING]) // spring only; the term is winter
const courses = new Map(
  [c701, c702, c703, d502, c901, c903, d901, m103, c501, c704, c602].map((c) => [String(c._id), c]),
)
const offering = (c, status = PUBLICATION_STATUS.PUBLISHED) => ({
  _id: id(),
  course: c._id,
  term: currentTerm._id,
  publicationStatus: status,
})
const offerings = [c701, c702, c703, d502, c901, c903, d901, c704]
  .map((c) => offering(c))
  .concat(offering(c501, PUBLICATION_STATUS.DRAFT))
const offeringOf = (c) => offerings.find((o) => String(o.course) === String(c._id))

// ---- Per-test state ----
let records // student id -> [{ course, status }]
let schedules // `${student}:${term}` -> stored schedule (course IDs)
let removals
let extraHours
let saveCalls
const key = (student, term) => `${student}:${term}`

const query = (resolveValue) => {
  let lean = false
  const chain = {
    select: () => chain,
    populate: () => chain,
    sort: () => chain,
    lean: () => {
      lean = true
      return chain
    },
    then: (resolve, reject) =>
      Promise.resolve()
        .then(() => resolveValue(lean))
        .then(resolve, reject),
  }
  return chain
}
const populateEntries = (entries) =>
  entries.map((entry) => ({ ...entry, course: courses.get(String(entry.course)) ?? entry.course }))

// A stand-in for a loaded StudentSchedule document: populated entries and a save()
// that runs the real schema validation before storing course IDs.
function scheduleDocument(stored) {
  const doc = {
    ...stored,
    entries: populateEntries(stored.entries),
    async save() {
      saveCalls.push(this.entries)
      const plain = {
        student: stored.student,
        term: stored.term,
        status: stored.status,
        entries: this.entries,
        // As loaded by the service's select: the model's pre-validate needs both.
        reopenedAt: this.reopenedAt,
        reopenReason: this.reopenReason,
      }
      await new StudentSchedule(plain).validate()
      stored.entries = this.entries.map((entry) => ({
        ...entry,
        course: entry.course?._id ?? entry.course,
      }))
      return this
    },
  }
  return doc
}

let server
let baseUrl
before(async () => {
  const inList = (filter, field, value) =>
    !filter[field]?.$in || filter[field].$in.map(String).includes(String(value))
  mock.method(User, 'findById', (userId) => query(() => users.get(String(userId)) ?? null))
  mock.method(Term, 'findById', (termId) => query(() => terms.get(String(termId)) ?? null))
  mock.method(Term, 'findCurrent', async () => currentTerm)
  mock.method(StudentSchedule, 'findOne', (filter) =>
    query((lean) => {
      const stored = schedules.get(key(filter.student, filter.term))
      if (!stored) return null
      return lean
        ? { ...stored, entries: populateEntries(stored.entries) }
        : scheduleDocument(stored)
    }),
  )
  mock.method(AcademicRecord, 'find', (filter) =>
    query(() =>
      (records.get(String(filter.student)) ?? []).map((r) => ({
        _id: id(),
        academicYear: '2025/2026',
        season: SEASONS.SPRING,
        ...r,
        course: courses.get(String(r.course._id)),
      })),
    ),
  )
  mock.method(CourseOffering, 'find', (filter) =>
    query(() =>
      offerings.filter(
        (o) => String(o.term) === String(filter.term) && inList(filter, 'course', o.course),
      ),
    ),
  )
  mock.method(MandatoryRemovalRequest, 'find', (filter) =>
    query(() =>
      removals.filter(
        (r) =>
          String(r.student) === String(filter.student) &&
          String(r.term) === String(filter.term) &&
          inList(filter, 'course', r.course),
      ),
    ),
  )
  mock.method(ExtraHoursRequest, 'find', (filter) =>
    query(() =>
      extraHours.filter(
        (r) =>
          String(r.student) === String(filter.student) &&
          String(r.term) === String(filter.term) &&
          filter.decision.$in.includes(r.decision),
      ),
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

const failedIn = (...list) => list.map((c) => ({ course: c, status: FAILED }))
const seedDraft = (student, extra = {}) =>
  schedules.set(key(student._id, currentTerm._id), {
    _id: id(),
    student: student._id,
    term: currentTerm._id,
    status: SCHEDULE_STATUS.DRAFT,
    entries: [],
    ...extra,
  })
const entry = (c, extra = {}) => ({
  course: c._id,
  offering: offeringOf(c)._id,
  slots: [],
  isMandatory: false,
  ...extra,
})
const stored = (student) => schedules.get(key(student._id, currentTerm._id))

beforeEach(() => {
  saveCalls = []
  removals = []
  extraHours = []
  schedules = new Map()
  records = new Map([
    [
      String(fits._id),
      [
        ...failedIn(c701, c702, m103, c501, c602),
        { course: c703, status: UNATTENDED },
        // Failed then passed: not a candidate.
        { course: d502, status: FAILED },
        { course: d502, status: PASSED },
      ],
    ],
    [String(probation._id), failedIn(c701, c702, c703, d502, c901, c903, d901)],
    [String(semester2._id), failedIn(m103)],
    [String(unassigned._id), failedIn(c701)],
    [String(noDraft._id), failedIn(c701)],
  ])
  seedDraft(fits, { entries: [entry(c704)] })
  seedDraft(probation)
  seedDraft(semester2)
  seedDraft(unassigned)
})

async function call(method, path, { user, body, rawBody, search = '' } = {}) {
  const token = user && jwt.sign({ sub: String(user._id) }, process.env.JWT_SECRET)
  const hasBody = body !== undefined || rawBody !== undefined
  const response = await fetch(`${baseUrl}/api/students/${path}${search}`, {
    method,
    headers: {
      ...(token ? { Cookie: `token=${token}` } : {}),
      ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
    },
    body: rawBody ?? (body !== undefined ? JSON.stringify(body) : undefined),
  })
  const json = await response.json()
  const text = JSON.stringify(json)
  for (const field of SENSITIVE) assert.equal(text.includes(field), false, `${field} leaked`)
  return { status: response.status, body: json }
}
const get = (student, options) =>
  call('GET', `${student._id ?? student}/mandatory-courses`, options)
const put = (student, courseList, options = {}) =>
  call('PUT', `${student._id ?? student}/draft-schedule/mandatory-courses`, {
    body: { courses: courseList.map((c) => String(c._id)) },
    ...options,
  })

// ---- GET ----

test('GET: the assigned Advisor sees candidates, flags and hours → 200', async () => {
  const { status, body } = await get(fits, { user: advisor })
  assert.equal(status, 200)
  const data = body.data
  assert.deepEqual(Object.keys(data).sort(), [
    'allowance',
    'canEdit',
    'candidates',
    'overBy',
    'remaining',
    'schedule',
    'staleMandatory',
    'student',
    'term',
    'usedMandatory',
    'usedOther',
    'warnings',
  ])
  assert.deepEqual(Object.keys(data.student).sort(), [
    '_id',
    'accountStatus',
    'fullName',
    'studentId',
  ])
  assert.equal(data.allowance.allowance, 28)
  assert.equal(data.usedMandatory, 0)
  assert.equal(data.usedOther, 4)
  assert.equal(data.remaining, 24)
  assert.deepEqual(data.canEdit, { allowed: true, reason: null })
  const by = Object.fromEntries(data.candidates.map((c) => [c.course.code, c]))
  assert.deepEqual(Object.keys(by).sort(), [
    'CSEN 501',
    'CSEN 602',
    'CSEN 701',
    'CSEN 702',
    'CSEN 703',
    'MATH 103',
  ])
  assert.equal(by['CSEN 701'].selectable, true)
  assert.deepEqual(by['CSEN 703'].reasons, [UNATTENDED])
  // C3: the three reasons, with the term's season from the term (winter).
  const expected = {
    'CSEN 602': ['season', 'Not offered in Winter'],
    'MATH 103': ['noOffering', 'No offering this term'],
    'CSEN 501': ['unpublished', 'Not published yet for this term'],
  }
  for (const [code, [key, text]] of Object.entries(expected)) {
    assert.equal(by[code].offered, false, code)
    assert.equal(by[code].notOfferedReason, key, code)
    assert.equal(by[code].unavailableReason, text, code)
    assert.equal(by[code].selectable, false, code)
  }
  assert.equal(by['CSEN 701'].notOfferedReason, null)
  // The catalogue seasons are used, not sent.
  assert.equal(JSON.stringify(data).includes('offeringSeasons'), false)
  assert.ok(data.warnings.includes('CSEN 701 is mandatory but not selected'))
})

test('GET: any Advisor may view; saving is explained as not allowed', async () => {
  const { status, body } = await get(fits, { user: otherAdvisor })
  assert.equal(status, 200)
  assert.deepEqual(body.data.canEdit, { allowed: false, reason: MESSAGES.NOT_ASSIGNED_ADVISOR })
})

test('GET (C8): no draft still lists candidates, with "create one first"', async () => {
  const { status, body } = await get(noDraft, { user: advisor })
  assert.equal(status, 200)
  assert.equal(body.data.schedule, null)
  assert.equal(body.data.candidates.length, 1)
  assert.deepEqual(body.data.canEdit, { allowed: false, reason: MESSAGES.NO_DRAFT })
})

test('GET (C6): semester 2 shows a null allowance and why saving is blocked', async () => {
  const { body } = await get(semester2, { user: coordinator })
  assert.equal(body.data.allowance.allowance, null)
  assert.equal(body.data.remaining, null)
  assert.deepEqual(body.data.canEdit, { allowed: false, reason: MESSAGES.NULL_ALLOWANCE })
})

test('GET: bad IDs and terms → 400 / 404', async () => {
  assert.equal((await get('not-an-id', { user: advisor })).status, 400)
  assert.equal((await get(id(), { user: advisor })).status, 404)
  assert.equal((await get(normalStudent, { user: advisor })).status, 404)
  assert.equal((await get(fits, { user: advisor, search: '?term=bad' })).status, 400)
  assert.equal((await get(fits, { user: advisor, search: `?term=${id()}` })).status, 404)
  assert.equal((await get(fits, { user: advisor, search: '?term=a&term=b' })).status, 400)
})

// ---- Roles ----

test('no token → 401 on GET and PUT', async () => {
  assert.equal((await get(fits)).status, 401)
  assert.equal((await put(fits, [c701])).status, 401)
})

test('Administrator, students and a removed Advisor → 403 on GET and PUT', async () => {
  for (const user of [administrator, studentUser, normalStudentUser, removedAdvisor]) {
    assert.equal((await get(fits, { user })).status, 403, user.role)
    assert.equal((await put(fits, [c701], { user })).status, 403, user.role)
  }
  assert.equal(saveCalls.length, 0)
})

test('another Advisor → 403; an unassigned student → Coordinator only', async () => {
  const other = await put(fits, [c701], { user: otherAdvisor })
  assert.equal(other.status, 403)
  assert.equal(other.body.message, MESSAGES.NOT_ASSIGNED_ADVISOR)
  const noAdvisor = await put(unassigned, [c701], { user: advisor })
  assert.equal(noAdvisor.status, 403)
  assert.equal(noAdvisor.body.message, MESSAGES.NO_ASSIGNED_ADVISOR)
  assert.equal((await put(unassigned, [c701], { user: coordinator })).status, 200)
})

// ---- PUT happy path ----

test('PUT: replaces only the mandatory entries and keeps the others → 200', async () => {
  seedDraft(fits, {
    entries: [entry(c704), entry(c702, { isMandatory: true })],
  })
  const { status, body } = await put(fits, [c701, c703], { user: advisor })
  assert.equal(status, 200)
  assert.equal(body.message, MESSAGES.SAVED)
  const entries = stored(fits).entries
  assert.deepEqual(
    entries.map((e) => [courses.get(String(e.course)).code, e.isMandatory]),
    [
      ['CSEN 704', false],
      ['CSEN 701', true],
      ['CSEN 703', true],
    ],
  )
  const mandatory = entries.filter((e) => e.isMandatory)
  for (const e of mandatory) {
    assert.deepEqual(e.slots, [])
    assert.equal(String(e.offering), String(offeringOf(courses.get(String(e.course)))._id))
  }
  assert.equal(body.data.usedMandatory, 9)
  assert.equal(body.data.usedOther, 4)
  assert.equal(body.data.remaining, 15)
})

test('PUT then GET: the selection is shown as saved', async () => {
  await put(fits, [c701], { user: coordinator })
  const { body } = await get(fits, { user: advisor })
  const selected = body.data.candidates.filter((c) => c.selected).map((c) => c.course.code)
  assert.deepEqual(selected, ['CSEN 701'])
  assert.equal(body.data.usedMandatory, 5)
})

test('PUT: client fields other than term and courses are ignored', async () => {
  const { status } = await call('PUT', `${fits._id}/draft-schedule/mandatory-courses`, {
    user: advisor,
    body: {
      courses: [String(c701._id)],
      isMandatory: false,
      slots: [String(id())],
      status: SCHEDULE_STATUS.PROCESSED,
      allowance: 99,
    },
  })
  assert.equal(status, 200)
  const saved = stored(fits)
  assert.equal(saved.status, SCHEDULE_STATUS.DRAFT)
  const mandatory = saved.entries.find((e) => e.isMandatory)
  assert.deepEqual(mandatory.slots, [])
})

test('PUT: an empty list clears the mandatory courses', async () => {
  seedDraft(fits, { entries: [entry(c701, { isMandatory: true }), entry(c704)] })
  const { status } = await put(fits, [], { user: advisor })
  assert.equal(status, 200)
  assert.deepEqual(
    stored(fits).entries.map((e) => e.isMandatory),
    [false],
  )
})

test('PUT (C1): a reopened draft can change → 200', async () => {
  seedDraft(probation, { reopenedAt: new Date('2026-10-12'), reopenReason: 'Fix a lab' })
  assert.equal((await put(probation, [c701], { user: advisor })).status, 200)
})

// ---- PUT boundaries ----

test('PUT (probation 26): exactly 26 → 200, 27 (one over) → 400', async () => {
  const at = await put(probation, [c701, c702, c703, c901, c903, d901], { user: advisor })
  assert.equal(at.status, 200)
  assert.equal(at.body.data.remaining, 0)
  const over = await put(probation, [c701, d502, c703, c901, c903, d901], { user: advisor })
  assert.equal(over.status, 400)
  assert.match(over.body.message, /need 27 hours but the allowance is 26. Remove 1 hour$/)
  // The rejected save left the 26-hour selection in place.
  assert.equal(stored(probation).entries.length, 6)
})

test('PUT (C6/C9): null allowance → 409', async () => {
  const { status, body } = await put(semester2, [], { user: advisor })
  assert.equal(status, 409)
  assert.equal(body.message, MESSAGES.NULL_ALLOWANCE)
})

test('PUT (C13): other courses over the remaining hours → 409 "Remove N hours"', async () => {
  // Probation allowance 26: 6 hours of other courses + 21 mandatory = 27.
  seedDraft(probation, { entries: [entry(d502)] })
  const { status, body } = await put(probation, [c701, c703, c901, c903, d901], {
    user: advisor,
  })
  assert.equal(status, 409)
  assert.equal(body.message, 'Remove 1 hour of other courses first')
})

test('PUT (C5): an extra-hours entry does not use the allowance', async () => {
  seedDraft(probation, { entries: [entry(d502, { extraHoursRequest: id() })] })
  const { status, body } = await put(probation, [c701, c702, c703, c901, c903, d901], {
    user: advisor,
  })
  assert.equal(status, 200)
  assert.equal(body.data.usedOther, 0)
  assert.equal(stored(probation).entries.filter((e) => e.extraHoursRequest).length, 1)
})

// ---- PUT rejected selections ----

test('PUT: bad bodies → 400 and nothing is saved', async () => {
  const path = `${fits._id}/draft-schedule/mandatory-courses`
  const bodies = [
    {},
    { courses: 'CSEN 701' },
    { courses: [123] },
    { courses: ['not-an-id'] },
    { courses: [String(c701._id), String(c701._id)] },
    { courses: [], term: 5 },
    [String(c701._id)],
  ]
  for (const body of bodies) {
    const { status } = await call('PUT', path, { user: advisor, body })
    assert.equal(status, 400, JSON.stringify(body))
  }
  assert.equal((await call('PUT', path, { user: advisor, rawBody: '{bad json' })).status, 400)
  assert.equal(saveCalls.length, 0)
})

test('PUT: non-candidate courses → 400', async () => {
  for (const c of [d502, c901, { _id: id() }]) {
    const { status } = await put(fits, [c], { user: advisor })
    assert.equal(status, 400, c.code)
  }
  assert.equal(saveCalls.length, 0)
})

test('PUT (C3): each not-offered reason is a 400 with the same wording as GET', async () => {
  const cases = [
    [c602, 'CSEN 602: Not offered in Winter'],
    [m103, 'MATH 103: No offering this term'],
    [c501, 'CSEN 501: Not published yet for this term'],
  ]
  for (const [c, message] of cases) {
    const { status, body } = await put(fits, [c], { user: advisor })
    assert.equal(status, 400, c.code)
    assert.equal(body.message, message)
  }
  // Several at once: one 400 listing each reason.
  const all = await put(fits, [c602, m103, c501], { user: advisor })
  assert.equal(all.status, 400)
  assert.deepEqual(
    all.body.errors.map((e) => e.message),
    cases.map(([, message]) => message),
  )
  assert.equal(saveCalls.length, 0)
})

test('PUT (C2): approved removal → 400; pending or rejected stays selectable', async () => {
  const removal = (c, status) => ({
    student: fits._id,
    term: currentTerm._id,
    course: c._id,
    status,
  })
  removals = [
    removal(c701, REQUEST_DECISION.APPROVED),
    removal(c702, REQUEST_DECISION.PENDING),
    removal(c703, REQUEST_DECISION.REJECTED),
  ]
  const removed = await put(fits, [c701], { user: advisor })
  assert.equal(removed.status, 400)
  assert.match(removed.body.message, /approved removal/)
  assert.equal((await put(fits, [c702, c703], { user: advisor })).status, 200)
})

test('PUT (C5): a course in a pending extra-hours request → 400', async () => {
  extraHours = [
    {
      student: fits._id,
      term: currentTerm._id,
      reference: 'EH-0042',
      decision: EXTRA_HOURS_DECISION.PENDING,
      withBachelorProject: true,
      items: [{ course: c702._id }],
    },
  ]
  const { status, body } = await put(fits, [c702], { user: advisor })
  assert.equal(status, 400)
  assert.match(body.message, /EH-0042/)
  const view = await get(fits, { user: advisor })
  const candidate = view.body.data.candidates.find((c) => c.course.code === 'CSEN 702')
  assert.equal(candidate.inExtraHours, true)
  assert.equal(candidate.selectable, false)
})

test('PUT (C10): a course already in the draft as another course → 409', async () => {
  seedDraft(fits, { entries: [entry(c701)] })
  const { status, body } = await put(fits, [c701], { user: advisor })
  assert.equal(status, 409)
  assert.match(body.message, /already in the draft as another course/)
})

test('PUT (C11): a stale mandatory entry is shown, then dropped on save', async () => {
  seedDraft(fits, { entries: [entry(d502, { isMandatory: true })] }) // d502 was passed
  const view = await get(fits, { user: advisor })
  assert.deepEqual(
    view.body.data.staleMandatory.map((s) => s.course.code),
    ['DMET 502'],
  )
  assert.equal(view.body.data.usedMandatory, 6)
  await put(fits, [c701], { user: advisor })
  assert.deepEqual(
    stored(fits).entries.map((e) => courses.get(String(e.course)).code),
    ['CSEN 701'],
  )
})

// ---- PUT not found / wrong state ----

test('PUT: no draft → 404; normal or unknown student → 404; malformed ID → 400', async () => {
  const none = await put(noDraft, [c701], { user: advisor })
  assert.equal(none.status, 404)
  assert.equal(none.body.message, MESSAGES.NO_DRAFT)
  assert.equal((await put(normalStudent, [c701], { user: coordinator })).status, 404)
  assert.equal((await put(id(), [c701], { user: coordinator })).status, 404)
  assert.equal((await put('nope', [c701], { user: coordinator })).status, 400)
  assert.equal((await put(fits, [c701], { user: advisor, search: '' })).status, 200)
})

test('PUT (C1): ready for student review or processed → 409, nothing saved', async () => {
  for (const status of [SCHEDULE_STATUS.READY_FOR_STUDENT_REVIEW, SCHEDULE_STATUS.PROCESSED]) {
    seedDraft(fits, { status, entries: [] })
    const result = await put(fits, [c701], { user: advisor })
    assert.equal(result.status, 409, status)
    assert.match(result.body.message, /can't change/)
  }
  assert.equal(saveCalls.length, 0)
})

test('PUT: a term in the body is used; a nonexistent term → 404', async () => {
  const path = `${fits._id}/draft-schedule/mandatory-courses`
  const ok = await call('PUT', path, {
    user: advisor,
    body: { term: String(currentTerm._id), courses: [String(c701._id)] },
  })
  assert.equal(ok.status, 200)
  const missing = await call('PUT', path, {
    user: advisor,
    body: { term: String(id()), courses: [String(c701._id)] },
  })
  assert.equal(missing.status, 404)
})
