import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { after, before, beforeEach, test } from 'node:test'
import jwt from 'jsonwebtoken'
import mongoose from 'mongoose'
import {
  ACCOUNT_STATUS,
  COURSE_RECORD_STATUS,
  COURSE_TYPES,
  EXTRA_HOURS_DECISION,
  EXTRA_HOUR_PRICES,
  MAJORS,
  ROLES,
  SCHEDULE_STATUS,
  SEASONS,
} from '../constants/index.js'
import {
  AcademicRecord,
  Counter,
  Course,
  ExtraHoursRequest,
  StudentSchedule,
  Term,
  User,
} from '../models/index.js'

// Req 60. Real Express routes, auth and role middleware over an in-memory store:
// every query and save is stubbed, no database connection or credentials are used,
// and any unexpected query fails the test.
process.env.NODE_ENV = 'test'
process.env.MONGO_URI = 'mongodb://127.0.0.1/unused-req60-test'
process.env.MONGO_DB = 'unused-req60-test'
process.env.JWT_SECRET = randomBytes(32).toString('hex')
const { default: app } = await import('../app.js')

const { FAILED, PASSED } = COURSE_RECORD_STATUS
const { CORE, HUMA, ELECTIVE } = COURSE_TYPES
const oid = () => new mongoose.Types.ObjectId()
const SECRET_HASH = '$2a$10$never-in-a-response'

// --- Catalogue: a small CSEN plan shaped like the real one ----------------
const catalogue = []
const course = (code, courseType, semester, creditHours = 4, major = MAJORS.CSEN) => {
  const entry = {
    _id: oid(),
    code,
    name: `Course ${code}`,
    creditHours,
    courseType,
    curriculum: [{ major, semester }],
  }
  catalogue.push(entry)
  return entry
}
const C = {
  // Semesters 1-6 (required for eligibility, req 59)
  CSEN102: course('CSEN 102', CORE, 1),
  MATH103: course('MATH 103', CORE, 1),
  DE101: course('DE 101', HUMA, 1),
  CSEN202: course('CSEN 202', CORE, 2),
  MNGT601: course('MNGT 601', HUMA, 6, 2),
  CSEN601: course('CSEN 601', CORE, 6),
  // English courses including RPW (core in the catalogue)
  AS102: course('AS 102', CORE, 1, 2),
  SM101: course('SM 101', CORE, 2, 2),
  RPW401: course('RPW 401', CORE, 3, 2),
  CPS402: course('CPS 402', CORE, 4, 2),
  // After semester 6
  CSEN701: course('CSEN 701', CORE, 7, 5),
  CSEN702: course('CSEN 702', CORE, 7, 5),
  CSEN703: course('CSEN 703', CORE, 7),
  CSEN901: course('CSEN 901', CORE, 9),
  HUMA1001: course('HUMA 1001', HUMA, 10),
  SEM1001: course('SEM 1001', HUMA, 10, 2),
  ELEC: course('CSEN 1101', ELECTIVE, null),
  DMET702: course('DMET 702', CORE, 7, 7, MAJORS.DMET),
}
const REQUIRED = [
  C.CSEN102,
  C.MATH103,
  C.DE101,
  C.CSEN202,
  C.MNGT601,
  C.CSEN601,
  C.AS102,
  C.SM101,
  C.RPW401,
  C.CPS402,
]

// --- People ---------------------------------------------------------------
const person = (role, extra = {}) => ({
  _id: oid(),
  role,
  accountStatus: ACCOUNT_STATUS.ACTIVE,
  fullName: `${role} user`,
  email: `${role}.${randomBytes(3).toString('hex')}@guc.edu.eg`,
  passwordHash: SECRET_HASH,
  ...extra,
})
const advisor = person(ROLES.ADVISOR, { inAdvisingSystem: true })
const removedAdvisor = person(ROLES.ADVISOR, { inAdvisingSystem: false })
const coordinator = person(ROLES.COORDINATOR)
const administrator = person(ROLES.ADMINISTRATOR)
const normalStudent = person(ROLES.NORMAL_STUDENT, { studentId: '60-00001' })
const actingStudent = person(ROLES.ADVISING_STUDENT, { studentId: '60-00002' })

const term = { _id: oid(), academicYear: '2026/2027', season: SEASONS.WINTER }
const otherTerm = { _id: oid(), academicYear: '2025/2026', season: SEASONS.SPRING }

// Each student: records as { course: status } overrides on top of "passed everything
// required"; `missing` codes have no record at all.
const STUDENT_SPECS = {
  eligible: {},
  oneFailed: { failed: [C.DE101] },
  twoFailed: { failed: [C.DE101, C.MNGT601] },
  threeFailed: { failed: [C.CSEN102, C.DE101, C.MNGT601] },
  noRpw: { missing: [C.RPW401] },
  oneEnglishMissing: { failed: [C.SM101] },
  probation: { gpa: 3.8 },
  noGpa: { gpa: null },
  processed: { status: SCHEDULE_STATUS.PROCESSED },
  review: { status: SCHEDULE_STATUS.READY_FOR_STUDENT_REVIEW },
  noDraft: { status: null },
  elsewhere: { elsewhere: true },
  withProject: { project: SEASONS.WINTER },
  pending: { project: SEASONS.WINTER, request: EXTRA_HOURS_DECISION.PENDING },
  approved: { project: SEASONS.WINTER, request: EXTRA_HOURS_DECISION.APPROVED },
  rejected: { project: SEASONS.WINTER, request: EXTRA_HOURS_DECISION.REJECTED },
}
const students = Object.fromEntries(
  Object.entries(STUDENT_SPECS).map(([label, spec], index) => [
    label,
    person(ROLES.ADVISING_STUDENT, {
      fullName: `Student ${label}`,
      studentId: `60-6${String(index).padStart(4, '0')}`,
      major: MAJORS.CSEN,
      currentSemester: 7,
      gpa: spec.gpa === undefined ? 2.0 : (spec.gpa ?? undefined),
    }),
  ]),
)
const users = new Map(
  [advisor, removedAdvisor, coordinator, administrator, normalStudent, actingStudent]
    .concat(Object.values(students))
    .map((user) => [String(user._id), user]),
)

// --- Store, rebuilt before every test --------------------------------------
let store
function buildStore() {
  store = { schedules: [], records: [], requests: [], counter: 0, saves: 0 }
  for (const [label, spec] of Object.entries(STUDENT_SPECS)) {
    const student = students[label]
    for (const required of REQUIRED) {
      if (spec.missing?.includes(required)) continue
      const failed = spec.failed?.includes(required)
      store.records.push({
        _id: oid(),
        student: student._id,
        course: required._id,
        status: failed ? FAILED : PASSED,
      })
    }
    if (spec.status === null) continue
    const schedule = {
      _id: oid(),
      student: student._id,
      term: term._id,
      // Already on the schedule: CSEN 703.
      entries: [{ course: C.CSEN703._id, offering: oid(), slots: [] }],
      status: spec.status ?? SCHEDULE_STATUS.DRAFT,
      version: 1,
      ...(spec.project && { bachelorProject: { season: spec.project } }),
    }
    store.schedules.push(schedule)
    if (spec.elsewhere) {
      store.schedules.push({
        _id: oid(),
        student: student._id,
        term: otherTerm._id,
        entries: [],
        status: SCHEDULE_STATUS.PROCESSED,
        version: 1,
        bachelorProject: { season: SEASONS.SPRING },
      })
    }
    if (spec.request) {
      store.counter += 1
      store.requests.push({
        _id: oid(),
        reference: `EH-${String(store.counter).padStart(4, '0')}`,
        student: student._id,
        term: term._id,
        requestedBy: advisor._id,
        withBachelorProject: true,
        items: [
          {
            course: C.CSEN701._id,
            creditHours: 5,
            isRepeat: false,
            pricePerHour: 800,
            subtotal: 4000,
          },
        ],
        totalHours: 5,
        totalAmount: 4000,
        decision: spec.request,
        history: [{ status: spec.request, by: coordinator._id, note: 'internal note' }],
        createdAt: new Date('2026-10-01'),
      })
    }
  }
}
beforeEach(() => {
  buildStore()
  hooks.failRequestSave = false
  hooks.beforeRecheck = null
})

const same = (a, b) => String(a) === String(b)
// Deep copy that keeps ObjectIds and Dates (structuredClone drops their classes).
const clone = (value) => {
  if (value instanceof mongoose.Types.ObjectId || value instanceof Date) return value
  if (Array.isArray(value)) return value.map(clone)
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, clone(inner)]))
  }
  return value
}

// --- Stubs -----------------------------------------------------------------
let server
let baseUrl
let originalExec
let originalSave
let originalStartSession
// Test hooks: make the next request save fail, or add a request right before the
// in-transaction re-check (what a concurrent POST would do).
const hooks = { failRequestSave: false, beforeRecheck: null }
let transactions = Promise.resolve()
before(async () => {
  originalExec = mongoose.Query.prototype.exec
  originalSave = mongoose.Model.prototype.save
  originalStartSession = mongoose.startSession
  // Transactions run one at a time (MongoDB makes the later of two conflicting
  // transactions on one schedule retry after the first commits) and roll back the
  // store when the work throws.
  mongoose.startSession = async () => ({
    async withTransaction(work) {
      const run = transactions.then(async () => {
        const snapshot = {
          schedules: store.schedules.map(clone),
          requests: store.requests.map(clone),
        }
        try {
          await work()
        } catch (error) {
          store.schedules = snapshot.schedules
          store.requests = snapshot.requests
          throw error
        }
      })
      transactions = run.catch(() => {})
      return run
    },
    async endSession() {},
  })
  mongoose.Query.prototype.exec = async function () {
    const filter = this.getFilter()
    const lean = Boolean(this._mongooseOptions.lean)
    if (this.model === User && this.op === 'findOne') {
      const user = users.get(String(filter._id))
      return user ? clone(user) : null
    }
    if (this.model === Term && this.op === 'findOne') {
      if (!filter._id) return term
      return [term, otherTerm].find((t) => same(t._id, filter._id)) ?? null
    }
    if (this.model === StudentSchedule && this.op === 'findOne') {
      if (filter.term?.$ne) {
        assert.ok(lean)
        const other = store.schedules.find(
          (s) =>
            same(s.student, filter.student) && !same(s.term, filter.term.$ne) && s.bachelorProject,
        )
        return other ? { ...clone(other), term: otherTerm } : null
      }
      const found = store.schedules.find(
        (s) => same(s.student, filter.student) && same(s.term, filter.term),
      )
      return found ? StudentSchedule.hydrate(clone(found)) : null
    }
    if (this.model === AcademicRecord && this.op === 'find') {
      return store.records.filter((r) => same(r.student, filter.student)).map(clone)
    }
    if (this.model === Course && this.op === 'find') return clone(catalogue)
    if (this.model === ExtraHoursRequest && this.op === 'findOne') {
      assert.equal(filter.withBachelorProject, true)
      if (filter.decision && hooks.beforeRecheck) {
        assert.ok(this.options.session, 'the re-check runs inside the transaction')
        hooks.beforeRecheck()
        hooks.beforeRecheck = null
      }
      const matches = store.requests
        .filter((r) => same(r.student, filter.student) && same(r.term, filter.term))
        .filter((r) => !filter.decision || filter.decision.$in.includes(r.decision))
        .sort((a, b) => b.createdAt - a.createdAt)
      return matches[0] ? clone(matches[0]) : null
    }
    if (this.model === Counter && this.op === 'findOneAndUpdate') {
      store.counter += 1
      return { _id: filter._id, seq: store.counter }
    }
    throw new Error(`Unexpected query: ${this.model.modelName}.${this.op}`)
  }
  mongoose.Model.prototype.save = async function () {
    await this.validate()
    store.saves += 1
    const plain = this.toObject({ virtuals: false })
    if (this.constructor === StudentSchedule) {
      const index = store.schedules.findIndex((s) => same(s._id, plain._id))
      store.schedules[index] = plain
    } else if (this.constructor === ExtraHoursRequest) {
      if (hooks.failRequestSave) throw new Error('Simulated failure saving the request')
      store.requests.push({ ...plain, createdAt: new Date() })
    } else {
      throw new Error(`Unexpected save: ${this.constructor.modelName}`)
    }
    return this
  }
  server = app.listen(0, '127.0.0.1')
  await new Promise((resolve, reject) => {
    server.once('listening', resolve)
    server.once('error', reject)
  })
  baseUrl = `http://127.0.0.1:${server.address().port}`
})
after(async () => {
  mongoose.Query.prototype.exec = originalExec
  mongoose.Model.prototype.save = originalSave
  mongoose.startSession = originalStartSession
  if (server) await new Promise((resolve) => server.close(resolve))
})

async function call(method, target, { user = advisor, body, term: termId, token } = {}) {
  const auth =
    token === null
      ? {}
      : { Cookie: `token=${token ?? jwt.sign({ sub: String(user._id) }, process.env.JWT_SECRET)}` }
  const query = termId ? `?term=${termId}` : ''
  const response = await fetch(
    `${baseUrl}/api/students/${target?._id ?? target}/bachelor-project${query}`,
    {
      method,
      headers: { ...auth, ...(body !== undefined && { 'Content-Type': 'application/json' }) },
      body:
        body === undefined || method === 'GET'
          ? undefined
          : typeof body === 'string'
            ? body
            : JSON.stringify(body),
    },
  )
  const text = await response.text()
  return { status: response.status, body: JSON.parse(text), text }
}
const post = (student, body, options) => call('POST', student, { ...options, body })
const ids = (...courses) => courses.map((c) => String(c._id))
const scheduleOf = (student) =>
  store.schedules.find((s) => same(s.student, student._id) && same(s.term, term._id))
const requestsOf = (student) => store.requests.filter((r) => same(r.student, student._id))
const assertNoSecrets = (text) => {
  for (const secret of [SECRET_HASH, 'passwordHash', '@guc.edu.eg', 'internal note', '"history"']) {
    assert.ok(!text.includes(secret), `response must not contain ${secret}`)
  }
}

// --- GET ------------------------------------------------------------------
test('GET returns eligibility, limits, schedule status and a filtered course picker', async () => {
  const { status, body, text } = await call('GET', students.eligible)
  assert.equal(status, 200)
  assert.equal(body.success, true)
  const data = body.data
  assert.equal(data.eligibility.status, 'eligible')
  assert.equal(data.canEdit, true)
  assert.equal(data.blockedReason, null)
  assert.equal(data.bachelorProject, null)
  assert.deepEqual(data.schedule.status, SCHEDULE_STATUS.DRAFT)
  assert.deepEqual(data.seasons, ['winter', 'spring'])
  assert.deepEqual(data.limits, { total: 4, core: 2, huma: 2 })
  assert.deepEqual(
    data.availableCourses.map((c) => c.code),
    ['CSEN 701', 'CSEN 702', 'CSEN 901', 'HUMA 1001', 'SEM 1001'],
    'no passed, elective, other-major or already-scheduled courses',
  )
  assert.equal(store.saves, 0, 'GET never writes')
  assertNoSecrets(text)
})

test('GET marks failed courses as repeats in the picker', async () => {
  const { body } = await call('GET', students.twoFailed)
  const repeats = body.data.availableCourses.filter((c) => c.isRepeat).map((c) => c.code)
  assert.deepEqual(repeats, ['DE 101', 'MNGT 601'])
})

test('GET explains why an ineligible student cannot get the project', async () => {
  const { body } = await call('GET', students.threeFailed)
  assert.equal(body.data.eligibility.status, 'notEligible')
  assert.equal(body.data.canEdit, false)
  assert.match(body.data.blockedReason, /not eligible/)
})

test('GET explains non-draft, missing draft and project elsewhere', async () => {
  assert.match(
    (await call('GET', students.processed)).body.data.blockedReason,
    /processed\. Reopen/,
  )
  assert.match(
    (await call('GET', students.review)).body.data.blockedReason,
    /ready for student review/,
  )
  const noDraft = (await call('GET', students.noDraft)).body.data
  assert.equal(noDraft.schedule, null)
  assert.match(noDraft.blockedReason, /Create a draft schedule/)
  assert.match((await call('GET', students.elsewhere)).body.data.blockedReason, /2025\/2026/)
})

test('GET shows the linked extra-hours request without history or notes', async () => {
  const { body, text } = await call('GET', students.pending)
  const request = body.data.extraHoursRequest
  assert.equal(request.reference, requestsOf(students.pending)[0].reference)
  assert.equal(request.decision, EXTRA_HOURS_DECISION.PENDING)
  assert.equal(request.items[0].course.code, 'CSEN 701')
  assert.equal(body.data.coursesLocked, true)
  assertNoSecrets(text)
})

// --- Eligibility ------------------------------------------------------------
for (const label of ['eligible', 'oneFailed', 'twoFailed']) {
  test(`eligible student (${label}) gets the project`, async () => {
    const { status, body } = await post(students[label], { season: 'winter' })
    assert.equal(status, 201)
    assert.equal(body.message, 'Bachelor project added for Winter')
    assert.deepEqual(scheduleOf(students[label]).bachelorProject, { season: 'winter' })
  })
}

for (const [label, reason] of [
  ['threeFailed', /3 unresolved failed semester 1–6 courses/],
  ['noRpw', /English course not completed: RPW 401/],
  ['oneEnglishMissing', /English course not completed: SM 101/],
]) {
  test(`ineligible student (${label}) is rejected with the reason`, async () => {
    const { status, body } = await post(students[label], { season: 'spring' })
    assert.equal(status, 409)
    assert.equal(body.message, 'The student is not eligible for the bachelor project')
    assert.ok(body.errors.some((e) => reason.test(e.message)))
    assert.equal(scheduleOf(students[label]).bachelorProject, undefined)
    assert.equal(store.saves, 0)
  })
}

// --- Course counts ----------------------------------------------------------
for (const picks of [
  [],
  [C.CSEN701],
  [C.CSEN701, C.HUMA1001],
  [C.CSEN701, C.CSEN702, C.SEM1001],
  [C.CSEN701, C.CSEN702, C.HUMA1001, C.SEM1001],
]) {
  test(`${picks.length} course(s) within the limits are accepted`, async () => {
    const { status } = await post(students.eligible, { season: 'spring', courses: ids(...picks) })
    assert.equal(status, 201)
    assert.equal(requestsOf(students.eligible).length, picks.length ? 1 : 0)
  })
}

for (const [name, picks, pattern] of [
  ['3rd core', [C.CSEN701, C.CSEN702, C.CSEN901], /At most 2 core courses/],
  ['3rd humanities', [C.DE101, C.MNGT601, C.HUMA1001], /At most 2 humanities courses/],
  [
    '5th course (3 core + 2 huma)',
    [C.CSEN701, C.CSEN702, C.CSEN901, C.HUMA1001, C.SEM1001],
    /At most 4 courses/,
  ],
  [
    '5th course (2 core + 3 huma)',
    [C.CSEN701, C.CSEN702, C.DE101, C.HUMA1001, C.SEM1001],
    /At most 4 courses/,
  ],
  ['an elective', [C.ELEC], /not a core or humanities course/],
]) {
  test(`${name} is rejected and nothing is written`, async () => {
    const counterBefore = store.counter
    const { status, body } = await post(students.twoFailed, {
      season: 'winter',
      courses: ids(...picks),
    })
    assert.equal(status, 400)
    assert.match(body.message, pattern)
    assert.equal(store.saves, 0)
    assert.equal(store.counter, counterBefore, 'no reference number is used up')
  })
}

test('each humanities course (German, Management, Seminar, Project Management) counts as humanities', async () => {
  for (const huma of [C.DE101, C.MNGT601, C.SEM1001, C.HUMA1001]) {
    buildStore()
    const { status } = await post(students.twoFailed, {
      season: 'winter',
      courses: ids(C.CSEN701, C.CSEN702, huma),
    })
    assert.equal(status, 201, `${huma.code} + 2 core is within limits`)
  }
  buildStore()
  const notHuma = await post(students.eligible, {
    season: 'winter',
    courses: ids(C.CSEN701, C.CSEN702, C.CSEN901),
  })
  assert.equal(notHuma.status, 400, 'a non-humanities course counts as core')
})

// --- Term -----------------------------------------------------------------
for (const season of ['winter', 'spring']) {
  test(`season ${season} is accepted and stored on the project`, async () => {
    assert.equal((await post(students.eligible, { season })).status, 201)
    assert.equal(scheduleOf(students.eligible).bachelorProject.season, season)
  })
}
for (const body of [
  { season: 'summer' },
  { season: '' },
  {},
  { season: 'Winter' },
  { season: 'WINTER' },
  { season: 'autumn' },
  { season: 1 },
]) {
  test(`season ${JSON.stringify(body.season)} is rejected`, async () => {
    const { status, body: res } = await post(students.eligible, body)
    assert.equal(status, 400)
    assert.equal(res.errors[0].field, 'season')
    assert.equal(store.saves, 0)
  })
}
test('a body that is not JSON is rejected', async () => {
  assert.equal((await post(students.eligible, '{bad')).status, 400)
})

// --- Extra hours (A1, A8, A11, A12) ----------------------------------------
test('courses become one pending extra-hours request with repeat and new prices', async () => {
  const expected = `EH-${String(store.counter + 1).padStart(4, '0')}`
  const { status, body } = await post(students.oneFailed, {
    season: 'spring',
    courses: ids(C.CSEN701, C.DE101),
  })
  assert.equal(status, 201)
  assert.equal(
    body.message,
    `Bachelor project added for Spring; extra-hours request ${expected} sent for approval`,
  )
  const [request] = requestsOf(students.oneFailed)
  assert.equal(request.reference, expected)
  assert.equal(request.withBachelorProject, true)
  assert.equal(request.decision, EXTRA_HOURS_DECISION.PENDING)
  assert.equal(request.settlementStatus, undefined)
  assert.ok(same(request.requestedBy, advisor._id))
  assert.ok(same(request.term, term._id), 'the draft term, not the chosen season (A8)')
  const [newItem, repeatItem] = request.items
  assert.deepEqual(
    { isRepeat: newItem.isRepeat, pricePerHour: newItem.pricePerHour, subtotal: newItem.subtotal },
    { isRepeat: false, pricePerHour: EXTRA_HOUR_PRICES.NEW_COURSE, subtotal: 5 * 800 },
  )
  assert.deepEqual(
    {
      isRepeat: repeatItem.isRepeat,
      pricePerHour: repeatItem.pricePerHour,
      subtotal: repeatItem.subtotal,
    },
    { isRepeat: true, pricePerHour: EXTRA_HOUR_PRICES.REPEATED_COURSE, subtotal: 4 * 1000 },
  )
  assert.equal(request.totalHours, 9)
  assert.equal(request.totalAmount, 8000)
  // Never added to the schedule's usable entries (req 87).
  assert.equal(scheduleOf(students.oneFailed).entries.length, 1)
  assert.equal(body.data.extraHoursRequest.reference, expected)
})

test('a coordinator can add it too, and is recorded as the requester', async () => {
  const { status } = await post(
    students.eligible,
    { season: 'winter', courses: ids(C.SEM1001) },
    { user: coordinator },
  )
  assert.equal(status, 201)
  assert.ok(same(requestsOf(students.eligible)[0].requestedBy, coordinator._id))
})

// --- Duplicates and completed courses --------------------------------------
test('the same course twice is rejected', async () => {
  const { status } = await post(students.eligible, {
    season: 'winter',
    courses: ids(C.CSEN701, C.CSEN701),
  })
  assert.equal(status, 400)
})
test('a completed course is rejected', async () => {
  const { status, body } = await post(students.eligible, {
    season: 'winter',
    courses: ids(C.CSEN102),
  })
  assert.equal(status, 409)
  assert.equal(body.message, 'CSEN 102 is already completed')
})
test('a course already on the schedule is rejected', async () => {
  const { status, body } = await post(students.eligible, {
    season: 'winter',
    courses: ids(C.CSEN703),
  })
  assert.equal(status, 409)
  assert.equal(body.message, 'CSEN 703 is already on this schedule')
})
test('a project already on another term is rejected (A6)', async () => {
  const { status, body } = await post(students.elsewhere, { season: 'winter' })
  assert.equal(status, 409)
  assert.match(body.message, /already on the student's 2025\/2026 schedule/)
})
test('adding again on the same draft updates it, with no second request', async () => {
  assert.equal(
    (await post(students.eligible, { season: 'winter', courses: ids(C.CSEN701) })).status,
    201,
  )
  const again = await post(students.eligible, { season: 'spring', courses: ids(C.CSEN701) })
  assert.equal(again.status, 200)
  assert.equal(again.body.message, 'Bachelor project updated for Spring')
  assert.equal(scheduleOf(students.eligible).bachelorProject.season, 'spring')
  assert.equal(requestsOf(students.eligible).length, 1)
})

// --- Probation (A2) ---------------------------------------------------------
test('an eligible probation student gets the project without courses', async () => {
  assert.equal((await post(students.probation, { season: 'winter' })).status, 201)
})
test('a probation student cannot take extra courses with it', async () => {
  const { status, body } = await post(students.probation, {
    season: 'winter',
    courses: ids(C.SEM1001),
  })
  assert.equal(status, 409)
  assert.match(body.message, /probation can't take extra courses/)
  assert.equal(store.saves, 0)
})
test('a missing GPA blocks extra courses too', async () => {
  const { status, body } = await post(students.noGpa, { season: 'winter', courses: ids(C.SEM1001) })
  assert.equal(status, 409)
  assert.match(body.message, /GPA is missing/)
  assert.equal((await post(students.noGpa, { season: 'winter' })).status, 201)
})

// --- Draft only (A3, A7, A10) ----------------------------------------------
for (const [label, pattern] of [
  ['processed', /processed\. Reopen it as a draft/],
  ['review', /ready for student review\. Reopen it as a draft/],
  ['noDraft', /Create a draft schedule for this term/],
]) {
  test(`POST and DELETE are blocked when the schedule is ${label}`, async () => {
    for (const method of ['POST', 'DELETE']) {
      const { status, body } = await call(method, students[label], { body: { season: 'winter' } })
      assert.equal(status, 409)
      assert.match(body.message, pattern)
    }
    assert.equal(store.saves, 0)
  })
}

// --- Linked request locks (A9) -----------------------------------------------
for (const label of ['pending', 'approved']) {
  test(`a ${label} request locks the courses and blocks removal, but the season can change`, async () => {
    const change = await post(students[label], {
      season: 'winter',
      courses: ids(C.CSEN701, C.SEM1001),
    })
    assert.equal(change.status, 409)
    const { reference } = requestsOf(students[label])[0]
    assert.match(
      change.body.message,
      new RegExp(`${reference} .* is ${label}\\. Changing the courses is blocked`),
    )
    const drop = await post(students[label], { season: 'winter', courses: [] })
    assert.equal(drop.status, 409)
    const remove = await call('DELETE', students[label])
    assert.equal(remove.status, 409)
    assert.match(remove.body.message, /Removing the project is blocked/)

    const season = await post(students[label], { season: 'spring', courses: ids(C.CSEN701) })
    assert.equal(season.status, 200)
    assert.equal(scheduleOf(students[label]).bachelorProject.season, 'spring')
    assert.equal(requestsOf(students[label]).length, 1)
    assert.equal(requestsOf(students[label])[0].decision, label, 'request status untouched')
  })
}

test('after a rejected request, new courses start a new request', async () => {
  const counterBefore = store.counter
  const { status, body } = await post(students.rejected, {
    season: 'winter',
    courses: ids(C.SEM1001),
  })
  assert.equal(status, 200)
  assert.equal(body.data.extraHoursRequest.items[0].course.code, 'SEM 1001')
  const requests = requestsOf(students.rejected)
  assert.equal(requests.length, 2)
  assert.equal(requests[0].decision, EXTRA_HOURS_DECISION.REJECTED, 'old request untouched')
  assert.equal(requests[1].reference, `EH-${String(counterBefore + 1).padStart(4, '0')}`)
})

// --- DELETE -----------------------------------------------------------------
test('DELETE removes the project from a draft', async () => {
  const { status, body } = await call('DELETE', students.withProject)
  assert.equal(status, 200)
  assert.equal(body.message, 'Bachelor project removed')
  assert.equal(scheduleOf(students.withProject).bachelorProject, undefined)
  assert.equal(body.data.bachelorProject, null)
})
test('DELETE with a finished (rejected) request is allowed', async () => {
  assert.equal((await call('DELETE', students.rejected)).status, 200)
})
test('DELETE without a project is 404', async () => {
  const { status, body } = await call('DELETE', students.eligible)
  assert.equal(status, 404)
  assert.equal(body.message, 'This schedule has no bachelor project')
})

// --- Auth and IDs on every endpoint -----------------------------------------
for (const method of ['GET', 'POST', 'DELETE']) {
  test(`${method}: no token is 401`, async () => {
    const { status } = await call(method, students.eligible, {
      token: null,
      body: { season: 'winter' },
    })
    assert.equal(status, 401)
  })
  test(`${method}: an invalid token is 401`, async () => {
    assert.equal((await call(method, students.eligible, { token: 'nope' })).status, 401)
  })
  for (const [name, user] of [
    ['normal student', normalStudent],
    ['advising student', actingStudent],
    ['the student themself', students.eligible],
    ['administrator', administrator],
    ['removed advisor', removedAdvisor],
  ]) {
    test(`${method}: ${name} is 403`, async () => {
      const { status } = await call(method, students.eligible, { user, body: { season: 'winter' } })
      assert.equal(status, 403)
      assert.equal(store.saves, 0)
    })
  }
  test(`${method}: invalid, missing and non-advising student IDs are 400/404`, async () => {
    const body = { season: 'winter' }
    assert.equal((await call(method, 'not-an-id', { body })).status, 400)
    for (const target of [oid(), normalStudent, advisor]) {
      const res = await call(method, target, { body })
      assert.equal(res.status, 404)
      assert.equal(res.body.message, 'Advising student not found')
    }
  })
  test(`${method}: invalid and missing term IDs are 400/404`, async () => {
    const body = { season: 'winter' }
    assert.equal((await call(method, students.eligible, { body, term: 'bad' })).status, 400)
    assert.equal((await call(method, students.eligible, { body, term: oid() })).status, 404)
  })
}

test('POST: invalid and nonexistent course IDs are 400/404', async () => {
  assert.equal((await post(students.eligible, { season: 'winter', courses: ['bad'] })).status, 400)
  const missing = await post(students.eligible, { season: 'winter', courses: [String(oid())] })
  assert.equal(missing.status, 404)
  assert.equal(missing.body.message, 'Course not found')
})

test('?term= targets that term’s schedule', async () => {
  const { status, body } = await call('GET', students.elsewhere, { term: otherTerm._id })
  assert.equal(status, 200)
  assert.equal(body.data.term.academicYear, '2025/2026')
})

test('responses never contain passwords, emails or request history', async () => {
  const responses = [
    await call('GET', students.pending),
    await post(students.eligible, { season: 'winter', courses: ids(C.CSEN701) }),
    await call('DELETE', students.withProject),
  ]
  for (const { text } of responses) assertNoSecrets(text)
})

// --- Major (Mohy's ruling) ---------------------------------------------------
test('a core course from another major is rejected', async () => {
  const { status, body } = await post(students.eligible, {
    season: 'winter',
    courses: ids(C.CSEN701, C.DMET702),
  })
  assert.equal(status, 400)
  assert.equal(body.message, 'DMET 702 is not in the CSEN study plan')
  assert.equal(body.errors[0].field, 'courses')
  assert.equal(store.saves, 0)
})

// --- Transaction and re-check -------------------------------------------------
test('double POST with different courses: one request, the other is blocked', async () => {
  const [first, second] = await Promise.all([
    post(students.eligible, { season: 'winter', courses: ids(C.CSEN701) }),
    post(students.eligible, { season: 'winter', courses: ids(C.SEM1001) }),
  ])
  assert.deepEqual([first.status, second.status].sort(), [201, 409])
  const blocked = first.status === 409 ? first : second
  assert.match(blocked.body.message, /is pending\. (Adding|Changing) the courses is blocked/)
  assert.equal(requestsOf(students.eligible).length, 1)
  assert.equal(scheduleOf(students.eligible).bachelorProject.season, 'winter')
})

test('double POST with the same courses still creates only one request', async () => {
  const body = { season: 'spring', courses: ids(C.CSEN701, C.SEM1001) }
  const responses = await Promise.all([
    post(students.eligible, body),
    post(students.eligible, body),
  ])
  const statuses = responses.map((r) => r.status)
  // One adds it (201). The other either finds the request in the re-check (409) or
  // runs after it and only updates the season, which is unchanged (200).
  assert.equal(statuses.filter((code) => code === 201).length, 1, `statuses: ${statuses}`)
  assert.ok(
    statuses.every((code) => [200, 201, 409].includes(code)),
    `statuses: ${statuses}`,
  )
  assert.equal(requestsOf(students.eligible).length, 1)
})

test('a request created just before the write is caught by the re-check, and nothing is saved', async () => {
  hooks.beforeRecheck = () =>
    store.requests.push({
      _id: oid(),
      reference: 'EH-9999',
      student: students.eligible._id,
      term: term._id,
      withBachelorProject: true,
      items: [],
      decision: EXTRA_HOURS_DECISION.PENDING,
      createdAt: new Date(),
    })
  const { status, body } = await post(students.eligible, {
    season: 'winter',
    courses: ids(C.CSEN701),
  })
  assert.equal(status, 409)
  assert.match(body.message, /EH-9999 .* is pending\. Adding courses is blocked/)
  assert.equal(scheduleOf(students.eligible).bachelorProject, undefined, 'schedule rolled back')
  assert.equal(requestsOf(students.eligible).length, 0, 'the injected request is rolled back too')
})

test('if saving the request fails, the schedule change is rolled back', async () => {
  hooks.failRequestSave = true
  const { status } = await post(students.eligible, { season: 'winter', courses: ids(C.CSEN701) })
  assert.equal(status, 500)
  assert.equal(scheduleOf(students.eligible).bachelorProject, undefined)
  assert.equal(requestsOf(students.eligible).length, 0)
})

test('DELETE re-checks for a request inside the transaction and rolls back', async () => {
  hooks.beforeRecheck = () =>
    store.requests.push({
      _id: oid(),
      reference: 'EH-9998',
      student: students.withProject._id,
      term: term._id,
      withBachelorProject: true,
      items: [],
      decision: EXTRA_HOURS_DECISION.PENDING,
      createdAt: new Date(),
    })
  const { status, body } = await call('DELETE', students.withProject)
  assert.equal(status, 409)
  assert.match(body.message, /EH-9998 .* Removing the project is blocked/)
  assert.deepEqual(scheduleOf(students.withProject).bachelorProject, { season: 'winter' })
})
