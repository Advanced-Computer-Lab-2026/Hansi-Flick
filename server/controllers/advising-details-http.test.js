import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { after, before, beforeEach, test } from 'node:test'
import jwt from 'jsonwebtoken'
import mongoose from 'mongoose'
import {
  ACADEMIC_STANDING,
  ACCOUNT_STATUS,
  ADVISING_REASONS,
  ADVISING_WORKFLOW_STATUS,
  COURSE_RECORD_STATUS as STATUS,
  MAJORS,
  ROLES,
  SCHEDULE_STATUS,
} from '../constants/index.js'
import { AcademicRecord, Course, StudentSchedule, Term, User } from '../models/index.js'
import { BACHELOR_ELIGIBILITY } from '../services/advising-details.service.js'
import { getWorkflowStatus } from '../services/workflow.service.js'

// Req 59. Real Express routes and middleware, a stubbed query boundary, no database
// connection. Any query this file doesn't expect throws, so a write fails the test.
process.env.NODE_ENV = 'test'
process.env.MONGO_URI = 'mongodb://127.0.0.1/unused-req59-test'
process.env.MONGO_DB = 'unused-req59-test'
process.env.JWT_SECRET = randomBytes(32).toString('hex')
const { default: app } = await import('../app.js')

const id = () => new mongoose.Types.ObjectId()
const SECRET_HASH = '$2a$10$never-in-a-response'

const staffOrStudent = (role, extra = {}) => ({
  _id: id(),
  role,
  accountStatus: ACCOUNT_STATUS.ACTIVE,
  fullName: `${role} user`,
  email: `${role}@guc.edu.eg`,
  passwordHash: SECRET_HASH,
  ...extra,
})
const advisor = staffOrStudent(ROLES.ADVISOR, { inAdvisingSystem: true })
const coordinator = staffOrStudent(ROLES.COORDINATOR)
const administrator = staffOrStudent(ROLES.ADMINISTRATOR)
const removedAdvisor = staffOrStudent(ROLES.ADVISOR, { inAdvisingSystem: false })
const deactivatedAdvisor = staffOrStudent(ROLES.ADVISOR, {
  inAdvisingSystem: true,
  accountStatus: ACCOUNT_STATUS.INACTIVE,
})

const STUDENT_UPDATED_AT = new Date('2026-10-01T08:00:00Z')
// Carries every sensitive field, and the stub below ignores select(), so these tests
// prove the response itself filters them out.
const advisingStudent = (extra = {}) =>
  staffOrStudent(ROLES.ADVISING_STUDENT, {
    fullName: 'Req 59 student',
    studentId: '59-59001',
    email: 'req59@student.guc.edu.eg',
    passwordChangedAt: new Date('2026-01-01T00:00:00Z'),
    major: MAJORS.CSEN,
    currentSemester: 5,
    gpa: 2.0,
    academicStanding: ACADEMIC_STANDING.GOOD,
    completedHours: 100,
    assignedAdvisor: id(),
    advisorHistory: [{ advisor: id() }],
    consecutiveProbationSemesters: 0,
    advisingReasons: [ADVISING_REASONS.UNATTENDED_COURSES],
    updatedAt: STUDENT_UPDATED_AT,
    ...extra,
  })

const student = advisingStudent()
const normalStudent = staffOrStudent(ROLES.NORMAL_STUDENT, {
  studentId: '59-59002',
  major: MAJORS.CSEN,
  currentSemester: 7,
  gpa: 2.0,
})

const users = new Map()
const add = (...docs) => docs.forEach((doc) => users.set(String(doc._id), doc))
add(advisor, coordinator, administrator, removedAdvisor, deactivatedAdvisor, student, normalStudent)

const course = (code, semester) => ({
  _id: id(),
  code,
  name: `${code} name`,
  curriculum: [MAJORS.CSEN, MAJORS.DMET].map((major) => ({ major, semester })),
})
const COURSES = [
  course('AS 102', 1),
  course('SM 101', 2),
  course('RPW 401', 3),
  course('CPS 402', 4),
  course('CSEN 102', 1),
  course('CSEN 301', 3),
  course('CSEN 501', 5),
  course('CSEN 601', 6),
  course('CSEN 701', 7),
]
const codeOf = (code) => COURSES.find((entry) => entry.code === code)._id
const REQUIRED_CODES = COURSES.filter(({ curriculum }) => curriculum[0].semester <= 6).map(
  ({ code }) => code,
)

const recordsByStudent = new Map()
const schedulesByStudent = new Map()
const passedExcept = (target, overrides = {}) => {
  recordsByStudent.set(
    String(target._id),
    REQUIRED_CODES.flatMap((code) =>
      (overrides[code] ?? [STATUS.PASSED]).map((status) => ({
        student: target._id,
        course: codeOf(code),
        status,
      })),
    ),
  )
}

let server, baseUrl, originalExec
let dataReads = []

before(async () => {
  originalExec = mongoose.Query.prototype.exec
  mongoose.Query.prototype.exec = async function () {
    const filter = this.getFilter()
    if (this.model === Term && this.op === 'findOne') return null
    if (this.model === User && this.op === 'findOne') {
      return users.get(String(filter._id)) ?? null
    }
    if (this.model === AcademicRecord && this.op === 'find') {
      dataReads.push({ model: 'AcademicRecord', filter })
      return recordsByStudent.get(String(filter.student)) ?? []
    }
    if (this.model === Course && this.op === 'find') {
      dataReads.push({ model: 'Course', filter, fields: this._fields })
      // Honours select(), so a field the controller doesn't ask for really is missing.
      return COURSES.map((entry) =>
        Object.fromEntries(
          Object.entries(entry).filter(([key]) => key === '_id' || this._fields?.[key]),
        ),
      )
    }
    if (this.model === StudentSchedule && this.op === 'findOne') {
      dataReads.push({ model: 'StudentSchedule', filter })
      return schedulesByStudent.get(String(filter.student)) ?? null
    }
    throw new Error(`Unexpected database operation: ${this.model.modelName}.${this.op}`)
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
  if (server) await new Promise((resolve) => server.close(resolve))
})
beforeEach(() => {
  dataReads = []
})

async function request(target, user = advisor, options = {}) {
  let cookie
  if (options.cookie !== undefined) cookie = options.cookie
  else if (user) {
    const claims = { sub: String(user._id), role: options.claimedRole ?? user.role }
    cookie = `token=${jwt.sign(claims, process.env.JWT_SECRET, {
      expiresIn: options.expired ? -1 : 60,
    })}`
  }
  const response = await fetch(
    `${baseUrl}/api/students/${target}/advising-details${options.query ?? ''}`,
    {
      method: options.method ?? 'GET',
      headers: {
        ...(cookie ? { Cookie: cookie } : {}),
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
    },
  )
  return { status: response.status, body: await response.json() }
}

const assertDenied = (result, status) => {
  assert.equal(result.status, status)
  assert.equal(result.body.success, false)
  assert.equal(result.body.data, undefined)
  assert.equal(typeof result.body.message, 'string')
}
// Denied callers must not trigger any academic or schedule read.
const assertNoDataRead = () => assert.deepEqual(dataReads, [])

// ---------------------------------------------------------------------------
// Access
// ---------------------------------------------------------------------------

for (const [label, user] of [
  ['Advisor', advisor],
  ['Coordinator', coordinator],
  ['Administrator', administrator],
]) {
  test(`${label} gets 200 for an advising student`, async () => {
    const { status, body } = await request(student._id, user)
    assert.equal(status, 200)
    assert.equal(body.success, true)
    assert.equal(body.data.student.studentId, student.studentId)
  })
}

test('an Advisor who is not the assigned advisor still gets 200', async () => {
  assert.notEqual(String(student.assignedAdvisor), String(advisor._id))
  assert.equal((await request(student._id, advisor)).status, 200)
})

test('students get 403, including an advising student asking for their own record', async () => {
  for (const user of [normalStudent, student]) {
    assertDenied(await request(student._id, user), 403)
  }
  assertNoDataRead()
})

test('a student token claiming to be an advisor is still 403', async () => {
  for (const claimedRole of [ROLES.ADVISOR, ROLES.ADMINISTRATOR]) {
    assertDenied(await request(student._id, student, { claimedRole }), 403)
  }
  assertNoDataRead()
})

test('a removed advisor and a deactivated advisor get 403', async () => {
  assertDenied(await request(student._id, removedAdvisor), 403)
  assertDenied(await request(student._id, deactivatedAdvisor), 403)
  assertNoDataRead()
})

test('no cookie, an invalid token, an expired token and a deleted user get 401', async () => {
  assertDenied(await request(student._id, null), 401)
  assertDenied(await request(student._id, null, { cookie: 'token=not-a-token' }), 401)
  assertDenied(await request(student._id, advisor, { expired: true }), 401)
  assertDenied(await request(student._id, { _id: id(), role: ROLES.ADVISOR }), 401)
  assertNoDataRead()
})

test('a malformed ID gets 400 before any data is read', async () => {
  for (const target of ['invalid', 'me', '123']) {
    assertDenied(await request(target), 400)
  }
  assertNoDataRead()
})

test('login and role are checked before the ID', async () => {
  assertDenied(await request('invalid', null), 401)
  assertDenied(await request('invalid', student), 403)
})

test('unknown, normal-student and staff targets get 404 with no data read', async () => {
  for (const target of [id(), normalStudent._id, advisor._id, coordinator._id]) {
    const result = await request(target)
    assertDenied(result, 404)
    assert.equal(result.body.message, 'Advising student not found')
  }
  assertNoDataRead()
})

test('a deactivated advising student can still be viewed', async () => {
  const inactive = advisingStudent({ accountStatus: ACCOUNT_STATUS.INACTIVE })
  add(inactive)
  assert.equal((await request(inactive._id)).status, 200)
})

// ---------------------------------------------------------------------------
// Only the needed fields
// ---------------------------------------------------------------------------

test('the response has exactly the expected shape', async () => {
  const target = advisingStudent({ gpa: 3.7, currentSemester: 5 })
  add(target)
  passedExcept(target, { 'RPW 401': [] })

  const { status, body } = await request(target._id)
  assert.equal(status, 200)
  assert.deepEqual(body, {
    success: true,
    message: '',
    data: {
      student: {
        _id: String(target._id),
        fullName: target.fullName,
        studentId: target.studentId,
        major: MAJORS.CSEN,
        currentSemester: 5,
        gpa: 3.7,
      },
      advisingReasons: [ADVISING_REASONS.UNATTENDED_COURSES],
      probation: true,
      probationNote: null,
      allowance: {
        allowance: 23,
        standardAllowance: 30,
        reduced: true,
        increaseBlocked: true,
        note: null,
      },
      workflow: {
        status: ADVISING_WORKFLOW_STATUS.NOT_STARTED,
        blockingStep: 'Advisor schedule draft',
        updatedAt: STUDENT_UPDATED_AT.toISOString(),
      },
      bachelorEligibility: {
        status: BACHELOR_ELIGIBILITY.NOT_ELIGIBLE,
        reasons: ['English course not completed: RPW 401'],
        failedCount: 0,
        maxFailedCourses: 2,
        failedCourses: [],
        englishNotPassed: [{ code: 'RPW 401', name: 'RPW 401 name', semester: 3 }],
        incompleteCourses: [],
      },
    },
  })
})

test('no sensitive field or value reaches the response, for any allowed role', async () => {
  for (const user of [advisor, coordinator, administrator]) {
    const { body } = await request(student._id, user)
    const text = JSON.stringify(body)
    for (const field of [
      'passwordHash',
      'passwordChangedAt',
      'email',
      'accountStatus',
      'assignedAdvisor',
      'advisorHistory',
      'academicStanding',
      'completedHours',
      'consecutiveProbationSemesters',
      'role',
    ]) {
      assert.equal(text.includes(`"${field}"`), false, `${field} must not be returned`)
    }
    assert.equal(text.includes(SECRET_HASH), false)
    assert.equal(text.includes(student.email), false)
  }
})

test('course queries select the name, and nothing beyond what the lists need', async () => {
  await request(student._id)
  const { fields } = dataReads.find(({ model }) => model === 'Course')
  assert.deepEqual(Object.keys(fields).sort(), ['code', 'curriculum', 'name'])
})

test('queries read only what they need, for this student', async () => {
  await request(student._id)
  const reads = Object.fromEntries(dataReads.map(({ model, filter }) => [model, filter]))
  assert.equal(String(reads.AcademicRecord.student), String(student._id))
  assert.equal(String(reads.StudentSchedule.student), String(student._id))
  assert.deepEqual(reads.Course, {
    $or: [
      { 'curriculum.major': MAJORS.CSEN },
      { code: { $in: ['AS 102', 'SM 101', 'CPS 402', 'RPW 401'] } },
    ],
  })
})

// ---------------------------------------------------------------------------
// Status comes from getWorkflowStatus, unchanged
// ---------------------------------------------------------------------------

const scheduleAt = '2026-10-05T09:00:00.000Z'
for (const [label, schedule, expected] of [
  ['no schedule', null, ADVISING_WORKFLOW_STATUS.NOT_STARTED],
  ['a draft', { status: SCHEDULE_STATUS.DRAFT }, ADVISING_WORKFLOW_STATUS.DRAFT],
  [
    'ready for student review',
    { status: SCHEDULE_STATUS.READY_FOR_STUDENT_REVIEW },
    ADVISING_WORKFLOW_STATUS.READY_FOR_STUDENT_REVIEW,
  ],
  ['processed', { status: SCHEDULE_STATUS.PROCESSED }, ADVISING_WORKFLOW_STATUS.PROCESSED],
  [
    'reopened',
    { status: SCHEDULE_STATUS.DRAFT, reopenedAt: new Date(scheduleAt), reopenReason: 'Fix' },
    ADVISING_WORKFLOW_STATUS.REOPENED,
  ],
]) {
  test(`status for ${label} is exactly what getWorkflowStatus returns`, async () => {
    const target = advisingStudent()
    add(target)
    const stored = schedule && { student: target._id, updatedAt: new Date(scheduleAt), ...schedule }
    if (stored) schedulesByStudent.set(String(target._id), stored)

    const { body } = await request(target._id)
    const direct = await getWorkflowStatus(target, stored)
    assert.deepEqual(body.data.workflow, JSON.parse(JSON.stringify(direct)))
    assert.equal(body.data.workflow.status, expected)
  })
}

test('an Advisor cannot change the status: no write method exists on this path', async () => {
  const target = advisingStudent()
  add(target)
  schedulesByStudent.set(String(target._id), {
    student: target._id,
    status: SCHEDULE_STATUS.DRAFT,
    updatedAt: new Date(scheduleAt),
  })
  const before = (await request(target._id)).body.data.workflow

  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    const result = await request(target._id, advisor, {
      method,
      body: { status: ADVISING_WORKFLOW_STATUS.PROCESSED },
    })
    assert.equal(result.status, 404, method)
    assert.equal(result.body.success, false, method)
  }

  assert.deepEqual((await request(target._id)).body.data.workflow, before)
})

test('query parameters cannot change the status', async () => {
  const target = advisingStudent()
  add(target)
  const { body } = await request(target._id, advisor, {
    query: `?status=${ADVISING_WORKFLOW_STATUS.PROCESSED}&workflow=${ADVISING_WORKFLOW_STATUS.PROCESSED}`,
  })
  assert.equal(body.data.workflow.status, ADVISING_WORKFLOW_STATUS.NOT_STARTED)
})

// ---------------------------------------------------------------------------
// The rules, through the API
// ---------------------------------------------------------------------------

test('semesters 1-2 return 200 with no allowance and no probation, whatever the GPA', async () => {
  for (const [currentSemester, gpa] of [
    [1, 4.0],
    [2, 3.7],
    [2, null],
  ]) {
    const target = advisingStudent({ currentSemester, gpa })
    add(target)
    const { status, body } = await request(target._id)
    assert.equal(status, 200)
    assert.equal(body.data.probation, false)
    assert.equal(body.data.probationNote, null)
    assert.equal(body.data.allowance.allowance, null)
    assert.equal(body.data.allowance.note, 'Not defined for this semester')
  }
})

test('the GPA boundary decides probation, even if the stored standing disagrees', async () => {
  for (const [gpa, academicStanding, probation, allowance] of [
    [3.69, ACADEMIC_STANDING.PROBATION, false, 34],
    [3.7, ACADEMIC_STANDING.GOOD, true, 26],
    [3.71, ACADEMIC_STANDING.GOOD, true, 26],
  ]) {
    const target = advisingStudent({ currentSemester: 3, gpa, academicStanding })
    add(target)
    const { body } = await request(target._id)
    assert.equal(body.data.probation, probation, `GPA ${gpa}`)
    assert.equal(body.data.allowance.allowance, allowance, `GPA ${gpa}`)
  }
})

test('semester 3+ with no GPA has unknown probation and a noted standard allowance', async () => {
  const target = advisingStudent({ currentSemester: 5 })
  delete target.gpa
  add(target)
  const { status, body } = await request(target._id)
  assert.equal(status, 200)
  assert.equal(body.data.student.gpa, null)
  assert.equal(body.data.probation, null)
  assert.equal(body.data.probationNote, 'GPA missing, cannot determine probation')
  assert.equal(body.data.allowance.allowance, 30)
  assert.equal(body.data.allowance.note, 'May be reduced if the student is on probation')
})

test('all advising reasons are returned, as stored', async () => {
  const advisingReasons = [
    ADVISING_REASONS.PROBATION,
    ADVISING_REASONS.MORE_THAN_TWO_FAILED,
    ADVISING_REASONS.TRANSFER,
  ]
  const target = advisingStudent({ advisingReasons })
  add(target)
  assert.deepEqual((await request(target._id)).body.data.advisingReasons, advisingReasons)
})

test('a student with no stored reasons gets an empty list', async () => {
  const target = advisingStudent()
  delete target.advisingReasons
  add(target)
  assert.deepEqual((await request(target._id)).body.data.advisingReasons, [])
})

test('eligibility is calculated from the student records', async () => {
  const eligible = advisingStudent()
  passedExcept(eligible)
  const twoFailed = advisingStudent()
  passedExcept(twoFailed, {
    'CSEN 102': [STATUS.FAILED],
    'CSEN 301': [STATUS.FAILED, STATUS.CURRENT],
  })
  const threeFailed = advisingStudent()
  passedExcept(threeFailed, {
    'CSEN 102': [STATUS.FAILED],
    'CSEN 301': [STATUS.FAILED],
    'CSEN 501': [STATUS.FAILED],
  })
  const resolved = advisingStudent()
  passedExcept(resolved, { 'CSEN 102': [STATUS.FAILED, STATUS.PASSED] })
  const incomplete = advisingStudent()
  passedExcept(incomplete, { 'CSEN 601': [], 'CSEN 501': [STATUS.UNATTENDED] })
  add(eligible, twoFailed, threeFailed, resolved, incomplete)

  const result = async (target) => (await request(target._id)).body.data.bachelorEligibility

  assert.equal((await result(eligible)).status, BACHELOR_ELIGIBILITY.ELIGIBLE)

  const two = await result(twoFailed)
  assert.equal(two.status, BACHELOR_ELIGIBILITY.ELIGIBLE)
  assert.deepEqual(two.failedCourses, [
    { code: 'CSEN 102', name: 'CSEN 102 name', semester: 1 },
    { code: 'CSEN 301', name: 'CSEN 301 name', semester: 3 },
  ])

  const three = await result(threeFailed)
  assert.equal(three.status, BACHELOR_ELIGIBILITY.NOT_ELIGIBLE)
  assert.equal(three.failedCount, 3)

  const fixed = await result(resolved)
  assert.equal(fixed.status, BACHELOR_ELIGIBILITY.ELIGIBLE)
  assert.equal(fixed.failedCount, 0)

  const missing = await result(incomplete)
  assert.equal(missing.status, BACHELOR_ELIGIBILITY.NOT_ELIGIBLE)
  assert.deepEqual(missing.incompleteCourses, [
    { code: 'CSEN 501', name: 'CSEN 501 name', semester: 5 },
    { code: 'CSEN 601', name: 'CSEN 601 name', semester: 6 },
  ])
})

test("another student's records are not used", async () => {
  const withRecords = advisingStudent()
  passedExcept(withRecords)
  const withoutRecords = advisingStudent()
  add(withRecords, withoutRecords)
  const { body } = await request(withoutRecords._id)
  assert.equal(body.data.bachelorEligibility.status, BACHELOR_ELIGIBILITY.NOT_ELIGIBLE)
})

test('an undeclared major returns 200 with eligibility that cannot be determined', async () => {
  const target = advisingStudent({
    major: MAJORS.UNDECLARED,
    advisingReasons: [ADVISING_REASONS.UNDECLARED_MAJOR],
  })
  add(target)
  passedExcept(target)
  const { status, body } = await request(target._id)
  assert.equal(status, 200)
  assert.equal(body.data.bachelorEligibility.status, BACHELOR_ELIGIBILITY.CANNOT_BE_DETERMINED)
  assert.equal(body.data.bachelorEligibility.failedCount, null)
  assert.deepEqual(body.data.advisingReasons, [ADVISING_REASONS.UNDECLARED_MAJOR])
})
