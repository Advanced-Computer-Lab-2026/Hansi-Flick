import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { after, before, test } from 'node:test'
import jwt from 'jsonwebtoken'
import mongoose from 'mongoose'
import {
  ACCOUNT_STATUS,
  COURSE_RECORD_STATUS,
  COURSE_TYPES,
  MAJORS,
  ROLES,
  SEASONS,
} from '../constants/index.js'
import { AcademicRecord, Course, User } from '../models/index.js'

// Real Express routes and middleware, isolated query fixtures, no database connection.
process.env.NODE_ENV = 'test'
process.env.MONGO_URI = 'mongodb://127.0.0.1/unused-history-test'
process.env.MONGO_DB = 'unused-history-test'
process.env.JWT_SECRET = randomBytes(32).toString('hex')
const { default: app } = await import('../app.js')
const id = () => new mongoose.Types.ObjectId()
const roles = Object.fromEntries(
  Object.values(ROLES).map((role) => [
    role,
    {
      _id: id(),
      role,
      accountStatus: ACCOUNT_STATUS.ACTIVE,
      fullName: role,
    },
  ]),
)
const student = {
  ...roles[ROLES.ADVISING_STUDENT],
  studentId: '54-54001',
  major: MAJORS.CSEN,
  currentSemester: 9,
  gpa: 2.345,
  completedHours: 4,
  assignedAdvisor: id(),
}
const other = { ...student, _id: id(), studentId: '54-54002' }
const inactive = { ...student, _id: id(), accountStatus: ACCOUNT_STATUS.INACTIVE }
const reset = { ...student, _id: id(), passwordChangedAt: new Date(Date.now() + 10000) }
const users = new Map(
  [...Object.values(roles), student, other, inactive, reset].map((u) => [String(u._id), u]),
)
const courses = [1, 2, 3].map((n) => ({
  _id: id(),
  code: `CSEN ${n}01`,
  name: `History course ${n}`,
  creditHours: 4,
  courseType: COURSE_TYPES.CORE,
  curriculum: [{ major: MAJORS.CSEN, semester: n }],
  prerequisites: [],
  offeringSeasons: [SEASONS.WINTER],
}))
courses[2].prerequisites = [courses[0]._id]
const records = [COURSE_RECORD_STATUS.PASSED, COURSE_RECORD_STATUS.CURRENT].map(
  (status, index) => ({
    _id: id(),
    student: student._id,
    course: courses[index]._id,
    status,
    grade: index === 0 ? 1.15 : null,
    academicYear: '2026/2027',
    season: SEASONS.WINTER,
  }),
)
let server, baseUrl, originalExec
const historyQueries = []

before(async () => {
  originalExec = mongoose.Query.prototype.exec
  mongoose.Query.prototype.exec = async function () {
    const filter = this.getFilter()
    if (this.model === User && this.op === 'findOne') {
      const user = users.get(String(filter._id))
      if (!user || (filter.role && user.role !== filter.role)) return null
      if (!this._fields) return user
      return Object.fromEntries(
        Object.entries(user).filter(([key]) => key === '_id' || this._fields[key]),
      )
    }
    if (this.model === AcademicRecord && this.op === 'find') {
      assert.ok([String(student._id), String(other._id)].includes(String(filter.student)))
      historyQueries.push(filter)
      return records.filter((r) => String(r.student) === String(filter.student))
    }
    if (this.model === Course && this.op === 'find') return courses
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

async function request(target = student._id, user = roles[ROLES.ADVISOR], options = {}) {
  const token = options.invalid
    ? 'invalid-session'
    : user &&
      jwt.sign({ sub: String(user._id), role: options.role ?? user.role }, process.env.JWT_SECRET, {
        expiresIn: options.expired ? -1 : 60,
      })
  const response = await fetch(
    `${baseUrl}/api/students/${target}/academic-history${options.query ?? ''}`,
    {
      headers: token ? { Cookie: `token=${token}` } : {},
    },
  )
  return { status: response.status, body: await response.json() }
}

for (const role of [ROLES.ADVISOR, ROLES.COORDINATOR]) {
  test(`${role} reads the required data for a student assigned to a different advisor`, async () => {
    assert.notEqual(String(student.assignedAdvisor), String(roles[role]._id))
    const { status, body } = await request(student._id, roles[role])
    assert.equal(status, 200)
    assert.equal(body.success, true)
    assert.equal(body.data.student.gpa, 2.345)
    assert.equal(body.data.student.completedHours, 4)
    assert.equal(body.data.completed[0].attempts[0].grade, 1.15)
    assert.equal(body.data.current[0].code, courses[1].code)
    assert.equal(body.data.remaining[0].prerequisites[0].code, courses[0].code)
    assert.deepEqual(body.data.remaining[0].offeringSeasons, [SEASONS.WINTER])
    assert.equal(body.data.remaining.filter((row) => row.kind === 'electiveSlot').length, 4)
    for (const field of ['passwordHash', 'passwordChangedAt', 'email', 'advisingReasons']) {
      assert.equal(JSON.stringify(body).includes(`"${field}"`), false)
    }
  })
}
test('a student can use me or their own ID, but a changed ID is denied before history is read', async () => {
  assert.equal((await request('me', student)).status, 200)
  assert.equal((await request(student._id, student)).status, 200)
  const count = historyQueries.length
  const result = await request(other._id, student, { query: '?role=advisor&studentId=me' })
  assert.equal(result.status, 403)
  assert.equal(result.body.data, undefined)
  assert.equal(historyQueries.length, count)
})
test('normal students and administrators remain denied even with forged role claims', async () => {
  for (const role of [ROLES.NORMAL_STUDENT, ROLES.ADMINISTRATOR]) {
    const result = await request(student._id, roles[role], { role: ROLES.ADVISOR })
    assert.equal(result.status, 403)
    assert.equal(result.body.data, undefined)
  }
})
test('missing, invalid, expired, deleted, inactive and pre-reset sessions are rejected', async () => {
  for (const [user, options, expected] of [
    [null, {}, 401],
    [student, { invalid: true }, 401],
    [student, { expired: true }, 401],
    [{ _id: id() }, {}, 401],
    [inactive, {}, 403],
    [reset, {}, 401],
  ]) {
    const result = await request(student._id, user, options)
    assert.equal(result.status, expected)
    assert.equal(result.body.data, undefined)
  }
})
test('malformed, absent, normal-student and staff targets never return academic data', async () => {
  assert.equal((await request('invalid')).status, 400)
  for (const target of [id(), roles[ROLES.NORMAL_STUDENT]._id, roles[ROLES.ADVISOR]._id, 'me']) {
    const result = await request(target)
    assert.equal(result.status, 404)
    assert.equal(result.body.data, undefined)
  }
})
test('empty history returns empty completed/current arrays and the student curriculum', async () => {
  const result = await request(other._id)
  assert.equal(result.status, 200)
  assert.deepEqual(result.body.data.completed, [])
  assert.deepEqual(result.body.data.current, [])
  assert.equal(result.body.data.remaining.length, 7)
})
