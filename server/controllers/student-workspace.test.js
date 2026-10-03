import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { after, before, test } from 'node:test'
import jwt from 'jsonwebtoken'
import mongoose from 'mongoose'
import { ACCOUNT_STATUS, COURSE_RECORD_STATUS, RECORD_SEASONS, ROLES } from '../constants/index.js'
import { AcademicRecord, User } from '../models/index.js'
import { getMandatoryCourseCandidates } from '../services/student-workspace.service.js'

// No database connection, seed, or credentials are used. HTTP tests use the real
// app/auth middleware with a stubbed Mongoose query boundary.
process.env.NODE_ENV = 'test'
process.env.MONGO_URI = 'mongodb://127.0.0.1/unused-req61-test'
process.env.MONGO_DB = 'unused-req61-test'
process.env.JWT_SECRET = randomBytes(32).toString('hex')
const { default: app } = await import('../app.js')
const { FAILED, UNATTENDED, PASSED, CURRENT } = COURSE_RECORD_STATUS
const id = () => new mongoose.Types.ObjectId()
const studentId = id()
const emptyStudentId = id()
const missingId = id()
const normalId = id()
const course = (code) => ({ _id: id(), code, name: `Course ${code}`, creditHours: 6 })
const failedCourse = course('CSEN 601')
const unattendedCourse = course('DMET 601')
const resolvedCourse = course('MATH 203')
const currentCourse = course('CSEN 701')
const attempt = (course, status, overrides = {}) => ({
  _id: id(),
  course,
  status,
  academicYear: '2025/2026',
  season: RECORD_SEASONS.WINTER,
  grade: status === FAILED ? 5 : status === PASSED ? 2 : null,
  ...overrides,
})
const records = [
  attempt(failedCourse, FAILED),
  attempt(failedCourse, FAILED, { season: RECORD_SEASONS.FIRST_MAKEUP }),
  attempt(unattendedCourse, UNATTENDED),
  attempt(resolvedCourse, FAILED),
  attempt(resolvedCourse, PASSED, { season: RECORD_SEASONS.SECOND_MAKEUP }),
  attempt(currentCourse, CURRENT),
]
const users = new Map()
const staff = Object.fromEntries(
  Object.values(ROLES).map((role) => {
    const user = { _id: id(), role, accountStatus: ACCOUNT_STATUS.ACTIVE }
    users.set(String(user._id), user)
    return [role, user]
  }),
)
users.set(String(studentId), {
  _id: studentId,
  role: ROLES.ADVISING_STUDENT,
  studentId: '64-12345',
  fullName: 'Test student',
  assignedAdvisor: id(),
  accountStatus: ACCOUNT_STATUS.ACTIVE,
})
users.set(String(emptyStudentId), { ...users.get(String(studentId)), _id: emptyStudentId })
users.set(String(normalId), {
  _id: normalId,
  role: ROLES.NORMAL_STUDENT,
  studentId: '64-12346',
  fullName: 'Normal test student',
})

test('groups unresolved attempts and excludes passed retakes and current-only courses', () => {
  const result = getMandatoryCourseCandidates(records)
  assert.deepEqual(
    result.map((candidate) => candidate.course.code),
    ['CSEN 601', 'DMET 601'],
  )
  assert.equal(result[0].attempts.length, 2)
  assert.deepEqual(result[0].reasons, [FAILED])
  assert.deepEqual(result[1].reasons, [UNATTENDED])
})

test('a passing attempt resolves failures regardless of query order', () => {
  assert.deepEqual(
    getMandatoryCourseCandidates([...records].reverse()).map((c) => c.course.code),
    ['CSEN 601', 'DMET 601'],
  )
})

test('keeps both reasons once when a course has failed and unattended attempts', () => {
  const result = getMandatoryCourseCandidates([
    attempt(failedCourse, FAILED),
    attempt(failedCourse, UNATTENDED),
  ])
  assert.deepEqual(result[0].reasons, [FAILED, UNATTENDED])
  assert.equal(result.length, 1)
})

test('current enrollment does not silently waive an unresolved failure', () => {
  assert.equal(
    getMandatoryCourseCandidates([attempt(failedCourse, FAILED), attempt(failedCourse, CURRENT)])
      .length,
    1,
  )
})

test('empty and resolved histories return no candidates', () => {
  assert.deepEqual(getMandatoryCourseCandidates([]), [])
  assert.deepEqual(getMandatoryCourseCandidates([attempt(resolvedCourse, PASSED)]), [])
})

test('orphaned unresolved records produce a visible error instead of hiding a candidate', () => {
  assert.throws(() => getMandatoryCourseCandidates([attempt(null, FAILED)]), { statusCode: 409 })
})

test('academic-record validation rejects grades incompatible with the status', async () => {
  const doc = new AcademicRecord({
    student: studentId,
    course: failedCourse._id,
    academicYear: '2025/2026',
    season: RECORD_SEASONS.WINTER,
    status: FAILED,
    grade: 2,
  })
  await assert.rejects(doc.validate(), /failed course has a grade worse/)
  doc.grade = 5
  await doc.validate()
  doc.status = UNATTENDED
  await assert.rejects(doc.validate(), /have no grade/)
  doc.grade = null
  await doc.validate()
})

let server
let baseUrl
let originalExec
before(async () => {
  originalExec = mongoose.Query.prototype.exec
  mongoose.Query.prototype.exec = async function () {
    if (this.model === User && this.op === 'findOne') {
      const user = users.get(String(this.getFilter()._id))
      // Match the controller's public projection; auth queries retain account fields.
      if (this._mongooseOptions.lean && user) {
        const { _id, fullName, studentId, role } = user
        return { _id, fullName, studentId, role }
      }
      return user ?? null
    }
    if (this.model === AcademicRecord && this.op === 'find') {
      assert.deepEqual(Object.keys(this.getFilter()), ['student'])
      return String(this.getFilter().student) === String(studentId) ? records : []
    }
    throw new Error('Unexpected database query in read-only requirement 61 test')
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

async function request(
  targetId = studentId,
  user = staff[ROLES.ADVISOR],
  cookie,
  resource = 'mandatory-course-candidates',
) {
  const token = user && jwt.sign({ sub: String(user._id) }, process.env.JWT_SECRET)
  const response = await fetch(`${baseUrl}/api/students/${targetId}/${resource}`, {
    headers: cookie ? { Cookie: cookie } : token ? { Cookie: `token=${token}` } : {},
  })
  return { status: response.status, body: await response.json() }
}

for (const role of [ROLES.ADVISOR, ROLES.COORDINATOR, ROLES.ADMINISTRATOR]) {
  test(`${role} can check normal and advising student roles before loading advising tabs`, async () => {
    for (const targetId of [normalId, studentId]) {
      const { status, body } = await request(targetId, staff[role], undefined, 'workspace')
      const student = users.get(String(targetId))
      assert.equal(status, 200)
      assert.equal(body.success, true)
      assert.deepEqual(body.data, {
        student: {
          _id: String(targetId),
          fullName: student.fullName,
          studentId: student.studentId,
          role: student.role,
        },
      })
    }
  })
}

test('workspace lookup rejects malformed, missing, and staff targets', async () => {
  assert.equal((await request('not-an-object-id', undefined, undefined, 'workspace')).status, 400)
  for (const targetId of [missingId, staff[ROLES.ADVISOR]._id]) {
    const { status, body } = await request(targetId, undefined, undefined, 'workspace')
    assert.equal(status, 404)
    assert.equal(body.message, 'Student not found')
  }
})

test('workspace lookup requires an active staff session', async () => {
  assert.equal((await request(normalId, null, undefined, 'workspace')).status, 401)
  for (const role of [ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT]) {
    assert.equal((await request(normalId, staff[role], undefined, 'workspace')).status, 403)
  }
  const inactive = { _id: id(), role: ROLES.ADMINISTRATOR, accountStatus: ACCOUNT_STATUS.INACTIVE }
  users.set(String(inactive._id), inactive)
  assert.equal((await request(normalId, inactive, undefined, 'workspace')).status, 403)
})

for (const role of [ROLES.ADVISOR, ROLES.COORDINATOR]) {
  test(`${role} can read any advising student, including another advisor's student`, async () => {
    const { status, body } = await request(studentId, staff[role])
    assert.equal(status, 200)
    assert.equal(body.success, true)
    assert.equal(body.data.approvedRemovalsChecked, false)
    assert.deepEqual(
      body.data.candidates.map((c) => c.course.code),
      ['CSEN 601', 'DMET 601'],
    )
    assert.equal(body.data.student.studentId, '64-12345')
    assert.equal(body.data.student.assignedAdvisor, undefined)
  })
}

for (const role of [ROLES.ADMINISTRATOR, ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT]) {
  test(`${role} cannot read candidates`, async () => {
    const { status, body } = await request(studentId, staff[role])
    assert.equal(status, 403)
    assert.equal(body.success, false)
    assert.ok(Array.isArray(body.errors))
    assert.equal(body.data, undefined)
  })
}

test('missing or invalid login is rejected', async () => {
  assert.equal((await request(studentId, null)).status, 401)
  assert.equal((await request(studentId, null, 'token=invalid')).status, 401)
})

test('deactivated staff cannot access the endpoint', async () => {
  const user = { _id: id(), role: ROLES.ADVISOR, accountStatus: ACCOUNT_STATUS.INACTIVE }
  users.set(String(user._id), user)
  assert.equal((await request(studentId, user)).status, 403)
})

test('malformed Mongo ID is rejected before querying academic records', async () => {
  assert.equal((await request('not-an-object-id')).status, 400)
})

test('unknown and non-advising targets return 404', async () => {
  assert.equal((await request(missingId)).status, 404)
  assert.equal((await request(normalId)).status, 404)
})

test('an advising student without unresolved records receives an empty list', async () => {
  const { status, body } = await request(emptyStudentId)
  assert.equal(status, 200)
  assert.deepEqual(body.data.candidates, [])
})
