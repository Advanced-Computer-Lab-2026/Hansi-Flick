import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { after, before, test } from 'node:test'
import jwt from 'jsonwebtoken'
import mongoose from 'mongoose'
import PDFDocument from 'pdfkit'
import { ACCOUNT_STATUS, COURSE_RECORD_STATUS, RECORD_SEASONS, ROLES } from '../constants/index.js'
import { AcademicRecord, Course, Term, User } from '../models/index.js'
import { isAcademicYear } from '../services/transcripts.service.js'
import { formatTranscriptGrade } from '../services/transcript-format.js'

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
const large = {
  ...student,
  _id: id(),
  studentId: '56-56001',
  fullName: 'José Müller — محمد أحمد علي '.repeat(8).trim(),
}
const users = new Map(
  [...Object.values(roles), student, empty, inactive, large].map((user) => [
    String(user._id),
    user,
  ]),
)
const course = { _id: id(), code: 'CSEN 101', name: 'Long course name', creditHours: 6 }
const orphan = id()
const longCourse = {
  _id: id(),
  code: 'CSEN 560',
  creditHours: 6,
  name: 'Advanced distributed systems — Études, Δοκιμή and قواعد البيانات with practical applications '
    .repeat(3)
    .trim(),
}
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
for (let index = 0; index < 56; index++) {
  rows.push({
    ...rows[index % 5],
    _id: id(),
    student: large._id,
    course: longCourse._id,
    season: Object.values(RECORD_SEASONS)[Math.floor(index / 12)],
  })
}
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
    if (this.model === Term) return { academicYear: '2026/2027', season: RECORD_SEASONS.WINTER }
    if (this.model === AcademicRecord) {
      historyFilters.push(filter)
      assert.ok(
        [student, empty, large, roles[ROLES.NORMAL_STUDENT]].some(
          (target) => String(target._id) === String(filter.student),
        ),
      )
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
      return [course, longCourse].filter((item) =>
        filter._id.$in.some((value) => String(value) === String(item._id)),
      )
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
  const headers = Object.fromEntries(response.headers)
  if (headers['content-type']?.startsWith('application/pdf')) {
    return { status: response.status, headers, buffer: Buffer.from(await response.arrayBuffer()) }
  }
  return { status: response.status, headers, body: await response.json() }
}
const transcriptPath = 'transcripts?academicYear=2025%2F2026'

for (const role of [ROLES.ADVISOR, ROLES.COORDINATOR]) {
  test(`${role} reads years and every attempt for another advisor's advising student`, async () => {
    assert.notEqual(String(student.assignedAdvisor), String(roles[role]._id))
    const years = await request(student._id, 'transcript-years', roles[role])
    assert.equal(years.status, 200)
    assert.deepEqual(years.body.data.years, ['2026/2027', '2025/2026', '2024/2025'])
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
test('the Coordinator can also open a normal student transcript; Advisors still cannot', async () => {
  const normal = roles[ROLES.NORMAL_STUDENT]._id
  for (const path of ['transcript-years', transcriptPath]) {
    assert.equal((await request(normal, path, roles[ROLES.COORDINATOR])).status, 200)
    assert.equal((await request(normal, path, roles[ROLES.ADVISOR])).status, 404)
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
test('current year is selectable without grades; absent historical years stay empty', async () => {
  assert.deepEqual((await request(empty._id)).body.data.years, ['2026/2027'])
  const current = (await request(empty._id, 'transcripts?academicYear=2026%2F2027')).body.data
  assert.deepEqual(current.records, [])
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

const pdfPath = (revision = '0'.repeat(64), year = '2025/2026') =>
  `transcripts/pdf?academicYear=${encodeURIComponent(year)}&revision=${revision}`
async function displayedPdf(target = student._id, user = roles[ROLES.ADVISOR]) {
  const view = await request(target, transcriptPath, user)
  assert.equal(view.status, 200)
  const pdf = await request(target, pdfPath(view.body.data.revision), user)
  return { view: view.body.data, pdf }
}
for (const user of [student, roles[ROLES.ADVISOR], roles[ROLES.COORDINATOR]]) {
  test(`req 56: ${user.role} downloads the displayed complete transcript`, async () => {
    const { view, pdf } = await displayedPdf(user === student ? 'me' : student._id, user)
    assert.equal(pdf.status, 200)
    assert.equal(pdf.buffer.subarray(0, 5).toString(), '%PDF-')
    assert.ok(pdf.buffer.toString('latin1').match(/\/Type \/Page\b/g).length <= 2)
    assert.match(pdf.headers['content-type'], /^application\/pdf/)
    assert.match(
      pdf.headers['content-disposition'],
      /^attachment; filename=(?:transcript-55-55001-2025-2026\.pdf|"transcript-55-55001-2025-2026\.pdf")$/,
    )
    assert.equal(pdf.headers['cache-control'], 'private, no-store')
    assert.equal(view.records.length, 7)
    if (process.env.TRANSCRIPT_PDF_QA_DIR && user === student) {
      await mkdir(process.env.TRANSCRIPT_PDF_QA_DIR, { recursive: true })
      await writeFile(path.join(process.env.TRANSCRIPT_PDF_QA_DIR, 'all-results.pdf'), pdf.buffer)
      await writeFile(
        path.join(process.env.TRANSCRIPT_PDF_QA_DIR, 'all-results.json'),
        JSON.stringify(view),
      )
    }
  })
}
test('req 56: PDF authentication, ownership and denied roles are independent of viewing', async () => {
  for (const [user, options, expected] of [
    [null, {}, 401],
    [student, { expired: true }, 401],
    [inactive, {}, 403],
    [{ _id: id() }, {}, 401],
    [roles[ROLES.NORMAL_STUDENT], {}, 403],
    [roles[ROLES.ADMINISTRATOR], {}, 403],
  ]) {
    const result = await request(student._id, pdfPath(), user, options)
    assert.equal(result.status, expected)
    assert.match(result.headers['content-type'], /application\/json/)
    assert.equal(result.headers['content-disposition'], undefined)
    assert.equal(result.body.success, false)
  }
  const beforeQueries = historyFilters.length
  assert.equal((await request(empty._id, pdfPath(), student)).status, 403)
  assert.equal(historyFilters.length, beforeQueries)
})
test('req 56: invalid targets, years and revisions never produce attachments', async () => {
  for (const [target, endpoint, status] of [
    ['invalid', pdfPath(), 400],
    [id(), pdfPath(), 404],
    [roles[ROLES.NORMAL_STUDENT]._id, pdfPath(), 404],
    [roles[ROLES.ADVISOR]._id, pdfPath(), 404],
    [student._id, pdfPath('0'.repeat(64), '2025/2027'), 400],
    [student._id, pdfPath('invalid'), 400],
    [student._id, 'transcripts/pdf?academicYear=2025%2F2026', 400],
    [student._id, `${pdfPath()}&academicYear=2024%2F2025`, 400],
    [student._id, `${pdfPath()}&revision=${'0'.repeat(64)}`, 400],
  ]) {
    const result = await request(target, endpoint)
    assert.equal(result.status, status)
    assert.equal(result.headers['content-disposition'], undefined)
  }
  const { pdf } = await displayedPdf(empty._id)
  assert.equal(pdf.status, 422)
  assert.match(pdf.body.message, /no academic records/i)
})
test('req 56: changes to records, course details or identity require a refresh', async () => {
  const revision = (await request(student._id, transcriptPath)).body.data.revision
  for (const [item, key, value] of [
    [rows[0], 'grade', 4.7],
    [course, 'name', 'Updated name'],
    [student, 'fullName', 'Updated student'],
  ]) {
    const previous = item[key]
    try {
      item[key] = value
      const stale = await request(student._id, pdfPath(revision))
      assert.equal(stale.status, 409)
      assert.equal(stale.headers['content-disposition'], undefined)
      assert.match(stale.body.message, /Refresh/)
      assert.equal((await displayedPdf()).pdf.status, 200)
    } finally {
      item[key] = previous
    }
  }
  assert.equal((await request(student._id, pdfPath(revision, '2024/2025'))).status, 409)
})
test('req 56: long Unicode text and every paginated record generate multiple readable pages', async () => {
  const { view, pdf } = await displayedPdf(large._id)
  assert.equal(pdf.status, 200)
  assert.equal(view.records.length, 56)
  const pages = pdf.buffer.toString('latin1').match(/\/Type \/Page\b/g)
  assert.ok(pages.length > 2)
  assert.ok(pages.length <= 20, 'Footers must not create additional pages')
  if (process.env.TRANSCRIPT_PDF_QA_DIR) {
    await mkdir(process.env.TRANSCRIPT_PDF_QA_DIR, { recursive: true })
    await writeFile(path.join(process.env.TRANSCRIPT_PDF_QA_DIR, 'multiple-pages.pdf'), pdf.buffer)
    await writeFile(
      path.join(process.env.TRANSCRIPT_PDF_QA_DIR, 'multiple-pages.json'),
      JSON.stringify(view),
    )
  }
})
test('req 56: generation failures stay JSON and the next download can retry', async () => {
  const previous = course.name
  try {
    for (const name of ['Unsupported glyph 🤖', 'Very long course title '.repeat(500)]) {
      course.name = name
      const { pdf } = await displayedPdf()
      assert.equal(pdf.status, 422)
      assert.equal(pdf.headers['content-disposition'], undefined)
      assert.match(pdf.headers['content-type'], /application\/json/)
    }
  } finally {
    course.name = previous
  }
  const results = await Promise.all(Array.from({ length: 3 }, () => displayedPdf()))
  assert.ok(results.every(({ pdf }) => pdf.status === 200))
})

test('req 56: unexpected PDF engine failure returns JSON 500 before attachment headers', async () => {
  const originalText = PDFDocument.prototype.text
  const originalLog = console.error
  const failure = new Error('Synthetic PDF engine failure')
  const logged = []
  try {
    PDFDocument.prototype.text = function () {
      throw failure
    }
    console.error = (error) => logged.push(error)
    const { pdf } = await displayedPdf()
    assert.equal(pdf.status, 500)
    assert.equal(pdf.headers['content-disposition'], undefined)
    assert.match(pdf.headers['content-type'], /application\/json/)
    assert.equal(pdf.body.success, false)
    assert.equal(pdf.body.message, 'Something went wrong on the server')
    assert.deepEqual(logged, [failure])
  } finally {
    PDFDocument.prototype.text = originalText
    console.error = originalLog
  }
  assert.equal((await displayedPdf()).pdf.status, 200)
})
