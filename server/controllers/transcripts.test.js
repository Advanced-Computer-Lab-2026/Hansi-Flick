import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { after, before, test } from 'node:test'
import jwt from 'jsonwebtoken'
import mongoose from 'mongoose'
import { ACCOUNT_STATUS, COURSE_RECORD_STATUS, RECORD_SEASONS, ROLES } from '../constants/index.js'
import { AcademicRecord, Course, User } from '../models/index.js'
import { isAcademicYear } from '../services/transcripts.service.js'
import { formatTranscriptGrade } from '../../client/src/pages/student-workspace/transcript-format.js'

process.env.NODE_ENV = 'test'
process.env.MONGO_URI = 'mongodb://127.0.0.1/unused-transcript-test'
process.env.MONGO_DB = 'unused-transcript-test'
process.env.JWT_SECRET = randomBytes(32).toString('hex')
const { default: app } = await import('../app.js')
const id = () => new mongoose.Types.ObjectId()
const roles = Object.fromEntries(
  Object.values(ROLES).map((role) => [
    role,
    { _id: id(), role, accountStatus: ACCOUNT_STATUS.ACTIVE },
  ]),
)
const student = {
  ...roles[ROLES.ADVISING_STUDENT],
  fullName: 'Transcript student',
  studentId: '55-55001',
  assignedAdvisor: id(),
}
const empty = { ...student, _id: id(), studentId: '55-55002' }
const inactive = { ...student, _id: id(), accountStatus: ACCOUNT_STATUS.INACTIVE }
const users = new Map(
  [...Object.values(roles), student, empty, inactive].map((user) => [String(user._id), user]),
)
const course = { _id: id(), code: 'CSEN 101', name: 'Long course name', creditHours: 6 }
const orphan = id()
const rows = Object.values(RECORD_SEASONS).map((season, index) => ({
  _id: id(),
  student: student._id,
  academicYear: '2025/2026',
  season,
  course: course._id,
  status:
    index === 0
      ? COURSE_RECORD_STATUS.FAILED
      : index === 2
        ? COURSE_RECORD_STATUS.CURRENT
        : COURSE_RECORD_STATUS.PASSED,
  grade: index === 0 ? 5 : index === 2 ? null : 1.15,
}))
rows.push({ ...rows[0], _id: id(), course: orphan })
rows.push({ ...rows[2], _id: id(), status: COURSE_RECORD_STATUS.UNATTENDED })
rows.push({ ...rows[4], _id: id(), academicYear: '2024/2025' })
let originalExec, server, baseUrl
const historyFilters = []
before(async () => {
  originalExec = mongoose.Query.prototype.exec
  mongoose.Query.prototype.exec = async function () {
    const filter = this.getFilter()
    if (this.model === User && this.op === 'findOne') {
      const user = users.get(String(filter._id))
      if (!user) return null
      return this._mongooseOptions.lean
        ? { _id: user._id, role: user.role, fullName: user.fullName, studentId: user.studentId }
        : user
    }
    if (this.model === AcademicRecord) {
      historyFilters.push(filter)
      assert.ok([student, empty].some((target) => String(target._id) === String(filter.student)))
      const records = rows.filter(
        (row) =>
          String(row.student) === String(filter.student) &&
          (!filter.academicYear || row.academicYear === filter.academicYear),
      )
      if (this.op === 'distinct') return [...new Set(records.map((row) => row.academicYear))]
      assert.equal(this.op, 'find')
      assert.equal(typeof filter.academicYear, 'string')
      return records
    }
    if (this.model === Course && this.op === 'find') {
      return filter._id.$in.some((value) => String(value) === String(course._id)) ? [course] : []
    }
    throw new Error('Unexpected query in transcript test')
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
  target = student._id,
  path = 'transcript-years',
  user = roles[ROLES.ADVISOR],
  options = {},
) {
  const token =
    user &&
    jwt.sign({ sub: String(user._id) }, process.env.JWT_SECRET, {
      expiresIn: options.expired ? -1 : 60,
    })
  const response = await fetch(`${baseUrl}/api/students/${target}/${path}`, {
    headers: token ? { Cookie: `token=${token}` } : {},
  })
  return { status: response.status, body: await response.json() }
}
const transcriptPath = 'transcripts?academicYear=2025%2F2026'

for (const role of [ROLES.ADVISOR, ROLES.COORDINATOR]) {
  test(`${role} reads years and every attempt for another advisor's advising student`, async () => {
    assert.notEqual(String(student.assignedAdvisor), String(roles[role]._id))
    const years = await request(student._id, 'transcript-years', roles[role])
    assert.equal(years.status, 200)
    assert.deepEqual(years.body.data.years, ['2025/2026', '2024/2025'])
    const { status, body } = await request(student._id, transcriptPath, roles[role])
    assert.equal(status, 200)
    assert.equal(body.data.records.length, 7)
    assert.deepEqual(
      [...new Set(body.data.records.map((row) => row.season))],
      Object.values(RECORD_SEASONS),
    )
    assert.equal(body.data.issues.length, 1)
    assert.equal(body.data.records.find((row) => row.courseId === String(orphan)).course, null)
    assert.equal(
      body.data.records.filter((row) => row.status === COURSE_RECORD_STATUS.FAILED).length,
      2,
    )
    assert.ok(body.data.records.some((row) => row.grade === 1.15))
    assert.ok(
      body.data.records.some(
        (row) => row.status === COURSE_RECORD_STATUS.CURRENT && row.grade === null,
      ),
    )
    assert.ok(
      body.data.records.some(
        (row) => row.status === COURSE_RECORD_STATUS.UNATTENDED && row.grade === null,
      ),
    )
  })
}

test('advising students can read their own years and transcript, never another target', async () => {
  for (const path of ['transcript-years', transcriptPath]) {
    assert.equal((await request('me', path, student)).status, 200)
    assert.equal((await request(student._id, path, student)).status, 200)
    const beforeQueries = historyFilters.length
    const denied = await request(empty._id, path, student)
    assert.equal(denied.status, 403)
    assert.equal(denied.body.data, undefined)
    assert.equal(historyFilters.length, beforeQueries)
  }
})

for (const role of [ROLES.ADMINISTRATOR, ROLES.NORMAL_STUDENT]) {
  test(`${role} cannot discover years or read transcripts`, async () => {
    for (const path of ['transcript-years', transcriptPath])
      assert.equal((await request(student._id, path, roles[role])).status, 403)
  })
}
test('both endpoints reject unauthenticated, expired, deactivated and deleted sessions', async () => {
  for (const path of ['transcript-years', transcriptPath]) {
    assert.equal((await request(student._id, path, null)).status, 401)
    assert.equal((await request(student._id, path, student, { expired: true })).status, 401)
    assert.equal((await request(student._id, path, inactive)).status, 403)
    assert.equal((await request(student._id, path, { _id: id() })).status, 401)
  }
})
test('malformed, nonexistent and non-advising targets are rejected on both endpoints', async () => {
  for (const path of ['transcript-years', transcriptPath]) {
    assert.equal((await request('invalid', path)).status, 400)
    for (const target of [id(), roles[ROLES.NORMAL_STUDENT]._id, roles[ROLES.ADVISOR]._id])
      assert.equal((await request(target, path)).status, 404)
  }
})
test('year validation rejects missing, malformed, duplicate and nonconsecutive years', async () => {
  for (const query of [
    '',
    '?academicYear=2025',
    '?academicYear=2025%2F2027',
    '?academicYear=2025%2F2026&academicYear=2024%2F2025',
    '?academicYear[]=2025%2F2026',
  ]) {
    assert.equal((await request(student._id, `transcripts${query}`)).status, 400)
  }
  assert.equal(isAcademicYear('2025/2026'), true)
})
test('a valid absent year stays empty; history discovery does not substitute configured terms', async () => {
  assert.deepEqual((await request(empty._id)).body.data.years, [])
  assert.deepEqual(
    (await request(student._id, 'transcripts?academicYear=2020%2F2021')).body.data.records,
    [],
  )
  const makeup = (await request(student._id, 'transcripts?academicYear=2024%2F2025')).body.data
  assert.equal(makeup.records.length, 1)
  assert.equal(makeup.records[0].season, RECORD_SEASONS.SECOND_MAKEUP)
  assert.equal(makeup.academicYear, '2024/2025')
})
test('grade display keeps null, exact mappings and unmapped values distinct', () => {
  assert.equal(formatTranscriptGrade(null), 'Not graded')
  assert.equal(formatTranscriptGrade(1), 'A (1)')
  assert.equal(formatTranscriptGrade(1.15), '1.15')
  assert.equal(formatTranscriptGrade(5), 'F (5)')
})
