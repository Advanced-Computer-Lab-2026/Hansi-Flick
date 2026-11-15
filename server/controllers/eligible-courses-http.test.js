import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { after, before, beforeEach, mock, test } from 'node:test'
import jwt from 'jsonwebtoken'
import mongoose from 'mongoose'
import {
  ACCOUNT_STATUS,
  COURSE_RECORD_STATUS,
  COURSE_TYPES,
  MAJORS,
  PUBLICATION_STATUS,
  ROLES,
  SCHEDULE_STATUS,
  SEASONS,
} from '../constants/index.js'
import {
  AcademicRecord,
  Course,
  CourseOffering,
  ExtraHoursRequest,
  MandatoryRemovalRequest,
  StudentSchedule,
  Term,
  User,
} from '../models/index.js'
import { REASONS } from '../services/eligible-courses.service.js'

// Req 70 (Mohy). Real Express app, routes, authenticate and requireRole; the Mongoose
// boundary is stubbed, so no database is used. Every write method is trapped to prove
// the GET never writes.
process.env.NODE_ENV = 'test'
process.env.MONGO_URI = 'mongodb://127.0.0.1/unused-req70-test'
process.env.MONGO_DB = 'unused-req70-test'
process.env.JWT_SECRET = randomBytes(32).toString('hex')
const { default: app } = await import('../app.js')

const id = () => new mongoose.Types.ObjectId()
const SENSITIVE = ['email', 'passwordHash', 'passwordChangedAt', 'token', 'gpa']
const { FAILED, PASSED } = COURSE_RECORD_STATUS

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
const coordinator = addUser({ _id: id(), role: ROLES.COORDINATOR })
const administrator = addUser({ _id: id(), role: ROLES.ADMINISTRATOR })
const studentUser = addUser({ _id: id(), role: ROLES.ADVISING_STUDENT, studentId: '70-79999' })
const advising = (overrides) =>
  addUser({
    _id: id(),
    role: ROLES.ADVISING_STUDENT,
    studentId: '70-70001',
    fullName: 'Req 70 Normal',
    assignedAdvisor: advisor._id,
    major: MAJORS.CSEN,
    currentSemester: 7, // 28 hours
    gpa: 2.4,
    ...overrides,
  })
const normal = advising()
const semester2 = advising({ studentId: '70-70011', currentSemester: 2 })
const undeclared = advising({ studentId: '70-70012', major: MAJORS.UNDECLARED })
const normalStudent = addUser({ _id: id(), role: ROLES.NORMAL_STUDENT, studentId: '70-70099' })

const currentTerm = {
  _id: id(),
  academicYear: '2026/2027',
  season: SEASONS.WINTER,
  termStart: new Date('2026-09-01'),
  termEnd: new Date('2099-01-31'),
}
const terms = new Map([[String(currentTerm._id), currentTerm]])

const course = (code, semester, hours, extra = {}) => ({
  _id: id(),
  code,
  name: `${code} name`,
  creditHours: hours,
  courseType: COURSE_TYPES.CORE,
  curriculum: [{ major: MAJORS.CSEN, semester }],
  offeringSeasons: [semester % 2 ? SEASONS.WINTER : SEASONS.SPRING],
  prerequisites: [],
  ...extra,
})
const c601 = course('CSEN 601', 6, 6)
const c701 = course('CSEN 701', 7, 5)
const c702 = course('CSEN 702', 7, 5, { prerequisites: [c601._id] })
const c704 = course('CSEN 704', 7, 4)
const c901 = course('CSEN 901', 9, 4)
const d702 = course('DMET 702', 7, 7, { curriculum: [{ major: MAJORS.DMET, semester: 7 }] })
const catalogue = [c601, c701, c702, c704, c901, d702]
const byId = new Map(catalogue.map((c) => [String(c._id), c]))
const offerings = [c701, c702, c704, c901, d702].map((c) => ({
  _id: id(),
  course: c._id,
  term: currentTerm._id,
  publicationStatus: PUBLICATION_STATUS.PUBLISHED,
}))

let records
let schedules
let writes

const query = (resolveValue) => {
  const chain = {
    select: () => chain,
    populate: () => chain,
    sort: () => chain,
    lean: () => chain,
    then: (resolve, reject) =>
      Promise.resolve()
        .then(() => resolveValue())
        .then(resolve, reject),
  }
  return chain
}
const withPrereqs = (c) => ({
  ...c,
  prerequisites: c.prerequisites.map((p) => ({ _id: p, code: byId.get(String(p)).code })),
})

let server
let baseUrl
before(async () => {
  mock.method(User, 'findById', (userId) => query(() => users.get(String(userId)) ?? null))
  mock.method(Term, 'findById', (termId) => query(() => terms.get(String(termId)) ?? null))
  mock.method(Term, 'findCurrent', async () => currentTerm)
  mock.method(StudentSchedule, 'findOne', (filter) =>
    query(() => {
      const stored = schedules.get(`${filter.student}:${filter.term}`)
      if (!stored) return null
      return {
        ...stored,
        entries: stored.entries.map((e) => ({ ...e, course: byId.get(String(e.course)) })),
      }
    }),
  )
  mock.method(AcademicRecord, 'find', (filter) =>
    query(() =>
      (records.get(String(filter.student)) ?? []).map((r) => ({
        _id: id(),
        academicYear: '2025/2026',
        season: SEASONS.SPRING,
        ...r,
        course: byId.get(String(r.course._id)),
      })),
    ),
  )
  mock.method(CourseOffering, 'find', (filter) =>
    query(() => offerings.filter((o) => String(o.term) === String(filter.term))),
  )
  mock.method(Course, 'find', (filter) =>
    query(() => {
      const [offered, plan] = filter.$or
      const ids = offered._id.$in.map(String)
      const major = plan['curriculum.major']
      return catalogue
        .filter((c) => ids.includes(String(c._id)) || c.curriculum.some((p) => p.major === major))
        .map(withPrereqs)
    }),
  )
  mock.method(MandatoryRemovalRequest, 'find', () => query(() => []))
  mock.method(ExtraHoursRequest, 'find', () => query(() => []))
  for (const Model of [User, Term, StudentSchedule, AcademicRecord, CourseOffering, Course]) {
    for (const name of [
      'create',
      'updateOne',
      'updateMany',
      'findOneAndUpdate',
      'findByIdAndUpdate',
      'deleteOne',
      'deleteMany',
      'insertMany',
      'bulkWrite',
    ]) {
      mock.method(Model, name, async () => {
        writes.push(`${Model.modelName}.${name}`)
        throw new Error('GET must not write')
      })
    }
  }
  mock.method(mongoose.Model.prototype, 'save', async function () {
    writes.push(`${this.constructor.modelName}.save`)
    throw new Error('GET must not write')
  })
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
  writes = []
  records = new Map([
    [
      String(normal._id),
      [
        { course: c601, status: FAILED },
        { course: c701, status: PASSED },
      ],
    ],
  ])
  schedules = new Map([
    [
      `${normal._id}:${currentTerm._id}`,
      {
        _id: id(),
        status: SCHEDULE_STATUS.DRAFT,
        entries: [{ course: c704._id, offering: offerings[2]._id, isMandatory: false }],
      },
    ],
  ])
})

async function get(student, { user, search = '' } = {}) {
  const token = user && jwt.sign({ sub: String(user._id) }, process.env.JWT_SECRET)
  const response = await fetch(
    `${baseUrl}/api/students/${student._id ?? student}/eligible-courses${search}`,
    { headers: token ? { Cookie: `token=${token}` } : {} },
  )
  const json = await response.json()
  const text = JSON.stringify(json)
  for (const field of SENSITIVE) assert.equal(text.includes(field), false, `${field} leaked`)
  assert.deepEqual(writes, [], 'GET wrote to the database')
  return { status: response.status, body: json }
}
const excluded = (data, code) => data.excluded.find((c) => c.code === code)

test('assigned Advisor → 200 with the full response shape', async () => {
  const { status, body } = await get(normal, { user: advisor })
  assert.equal(status, 200)
  const data = body.data
  assert.deepEqual(Object.keys(data).sort(), [
    'allowance',
    'allowanceNote',
    'courses',
    'draft',
    'excluded',
    'message',
    'remaining',
    'student',
    'term',
    'usedMandatory',
    'usedOther',
  ])
  assert.deepEqual(data.student, {
    _id: String(normal._id),
    studentId: '70-70001',
    name: 'Req 70 Normal',
    semester: 7,
    major: 'CSEN',
  })
  assert.equal(data.term.name, 'Winter 2026/2027')
  assert.equal(data.allowance, 28)
  assert.equal(data.usedMandatory, 0)
  assert.equal(data.usedOther, 4)
  assert.equal(data.remaining, 24)
  assert.deepEqual(data.draft, { exists: true, status: 'draft', reopened: false })
  assert.deepEqual(
    data.courses.map((c) => [c.code, c.inDraft, c.fitsRemaining]),
    [['CSEN 704', true, true]],
  )
  // Failed and spring-only: the offering reason comes first, MANDATORY is kept in allReasons.
  assert.equal(excluded(data, 'CSEN 601').reasonCode, REASONS.NOT_OFFERED_SEASON)
  assert.deepEqual(
    excluded(data, 'CSEN 601').allReasons.map((r) => r.reasonCode),
    [REASONS.NOT_OFFERED_SEASON, REASONS.MANDATORY],
  )
  assert.equal(excluded(data, 'CSEN 701').reasonCode, REASONS.COMPLETED)
  assert.equal(excluded(data, 'CSEN 702').reasonCode, REASONS.PREREQ_UNMET)
  assert.equal(excluded(data, 'CSEN 901').reasonCode, REASONS.SEMESTER_AHEAD)
  assert.equal(excluded(data, 'DMET 702').reasonCode, REASONS.NOT_IN_PLAN)
})

test('another Advisor and a Coordinator may view → 200', async () => {
  assert.equal((await get(normal, { user: otherAdvisor })).status, 200)
  assert.equal((await get(normal, { user: coordinator })).status, 200)
})

test('Administrator and Student → 403 (D7)', async () => {
  assert.equal((await get(normal, { user: administrator })).status, 403)
  assert.equal((await get(normal, { user: studentUser })).status, 403)
})

test('no auth → 401', async () => {
  assert.equal((await get(normal)).status, 401)
})

test('normal student → 404, unknown student → 404, bad id → 400', async () => {
  const notAdvising = await get(normalStudent, { user: advisor })
  assert.equal(notAdvising.status, 404)
  assert.equal(notAdvising.body.message, 'Advising student not found')
  assert.equal((await get(id(), { user: advisor })).status, 404)
  assert.equal((await get('not-an-id', { user: advisor })).status, 400)
})

test('bad term → 400, unknown term → 404, explicit term → 200', async () => {
  assert.equal((await get(normal, { user: advisor, search: '?term=nope' })).status, 400)
  assert.equal((await get(normal, { user: advisor, search: `?term=${id()}` })).status, 404)
  const ok = await get(normal, { user: advisor, search: `?term=${currentTerm._id}` })
  assert.equal(ok.status, 200)
  assert.equal(ok.body.data.term._id, String(currentTerm._id))
})

test('no draft still lists courses; semester 2 → allowance and remaining null', async () => {
  const { status, body } = await get(semester2, { user: advisor })
  assert.equal(status, 200)
  assert.equal(body.data.draft.exists, false)
  assert.equal(body.data.allowance, null)
  assert.equal(body.data.remaining, null)
  assert.equal(body.data.allowanceNote, 'Not defined for this semester')
  // Offered semester 7 courses are ahead of semester 2.
  assert.equal(excluded(body.data, 'CSEN 704').reasonCode, REASONS.SEMESTER_AHEAD)
  assert.equal(body.data.courses.length, 0)
})

test('undeclared major → 200 with no courses and "Major not declared" (D8)', async () => {
  const { status, body } = await get(undeclared, { user: advisor })
  assert.equal(status, 200)
  assert.deepEqual(body.data.courses, [])
  assert.deepEqual(body.data.excluded, [])
  assert.equal(body.data.message, 'Major not declared')
})
