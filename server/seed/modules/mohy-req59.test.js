import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { afterEach, mock, test } from 'node:test'
import mongoose from 'mongoose'
import { ROLES } from '../../constants/index.js'
import { AcademicRecord, Course, Preference, User } from '../../models/index.js'
import {
  getAdvisingReasons,
  getAllowance,
  getBachelorEligibility,
  getProbation,
} from '../../services/advising-details.service.js'
import { CURRICULUM } from '../data/curriculum.js'
import seed, { REQ59_FIXTURES, seedAdvisingDetailsFixtures } from './mohy.js'

// Req 59. Runs the real fixture code against mocked model calls, with no database, then
// feeds the result through the real service. A real seed is still needed end to end.
afterEach(() => mock.restoreAll())

const NOTE_GPA = 'GPA missing, cannot determine probation'
const NOTE_MAY_REDUCE = 'May be reduced if the student is on probation'
const row = (reasons, probation, allowance, standardAllowance, eligibility, failedCount, more) => ({
  reasons,
  probation,
  probationNote: null,
  allowance,
  standardAllowance,
  reduced: probation === true,
  allowanceNote: null,
  workflowStatus: 'notStarted',
  eligibility,
  failedCount,
  failedCourses: [],
  englishNotPassed: [],
  hasIncomplete: false,
  ...more,
})
const planned = (...codes) =>
  codes.map((code) => {
    const { name, curriculum } = CURRICULUM.find((entry) => entry.code === code)
    return { code, name, semester: curriculum.find(({ major }) => major === 'CSEN').semester }
  })
const ENGLISH_AHEAD = planned('CPS 402', 'RPW 401')

// The fixture table in the Req 59 report, and what the Postman collection asserts.
const EXPECTED = {
  '59-59001': row(['probation'], true, 26, 34, 'notEligible', 0, {
    englishNotPassed: ENGLISH_AHEAD,
    hasIncomplete: true,
  }),
  '59-59002': row(['transfer'], false, 34, 34, 'notEligible', 0, {
    englishNotPassed: ENGLISH_AHEAD,
    hasIncomplete: true,
  }),
  '59-59003': row(['probation'], true, 23, 30, 'notEligible', 0, { hasIncomplete: true }),
  '59-59004': row(['transfer'], false, 28, 28, 'eligible', 0),
  '59-59005': row(['transfer'], false, 28, 28, 'eligible', 2, {
    failedCourses: planned('CSEN 102', 'MATH 103'),
  }),
  '59-59006': row(['moreThanTwoFailed'], false, 28, 28, 'notEligible', 3, {
    failedCourses: planned('CSEN 102', 'MATH 103', 'PHYS 101'),
  }),
  '59-59007': row(['transfer'], false, 28, 28, 'notEligible', 0, {
    englishNotPassed: planned('RPW 401'),
  }),
  '59-59008': row(['unattendedCourses'], false, 28, 28, 'eligible', 0),
  '59-59009': row(
    ['probation', 'moreThanTwoFailed', 'unattendedCourses'],
    true,
    26,
    34,
    'notEligible',
    3,
    {
      failedCourses: planned('ELCT 301', 'MATH 301', 'PHYSt 301'),
      englishNotPassed: ENGLISH_AHEAD,
      hasIncomplete: true,
    },
  ),
  '59-59010': row(['undeclaredMajor'], false, 34, 34, 'cannotBeDetermined', null),
  '59-59011': row(['transfer'], null, 30, 30, 'notEligible', 0, {
    probationNote: NOTE_GPA,
    allowanceNote: NOTE_MAY_REDUCE,
    hasIncomplete: true,
  }),
}

// A dev database: the real curriculum plus the transcript fixture's course, which has no
// fixed semester.
const catalogue = () =>
  [
    ...CURRICULUM,
    { code: 'CSEN 956', curriculum: [{ major: 'CSEN', semester: null }], creditHours: 6 },
  ].map((course) => ({ ...course, _id: new mongoose.Types.ObjectId() }))

const fakeBase = () => ({
  terms: {
    previous: { academicYear: '2025/2026', season: 'spring' },
    current: { _id: new mongoose.Types.ObjectId(), academicYear: '2026/2027', season: 'winter' },
  },
  users: {
    advisors: [{ _id: new mongoose.Types.ObjectId() }],
    advisingStudents: [{ _id: new mongoose.Types.ObjectId(), studentId: '58-11562' }],
  },
})

// Runs the seed code, validating every document against the real models.
async function runFixtures({ existing = () => false } = {}) {
  const courses = catalogue()
  const users = []
  const records = []
  mock.method(User, 'exists', async (filter) => existing(filter))
  mock.method(Course, 'find', () => ({ select: () => ({ lean: async () => courses }) }))
  mock.method(User, 'create', async (data) => {
    const user = new User(data)
    await user.validate()
    users.push(user)
    return user
  })
  mock.method(AcademicRecord, 'create', async (docs) => {
    for (const doc of docs) {
      const record = new AcademicRecord(doc)
      await record.validate()
      records.push(record)
    }
  })
  await seedAdvisingDetailsFixtures(fakeBase())
  return { courses, users, records }
}

const outcomeFor = (user, records, courses) => {
  const studentRecords = records
    .filter((record) => String(record.student) === String(user._id))
    .map(({ course, status }) => ({ course, status }))
  const allowance = getAllowance(user.currentSemester, user.gpa)
  const { probation, note } = getProbation(user.currentSemester, user.gpa)
  const eligibility = getBachelorEligibility({
    major: user.major,
    records: studentRecords,
    courses,
  })
  return {
    reasons: getAdvisingReasons({ advisingReasons: [...(user.advisingReasons ?? [])] }),
    probation,
    probationNote: note,
    allowance: allowance.allowance,
    standardAllowance: allowance.standardAllowance,
    reduced: allowance.reduced,
    allowanceNote: allowance.note,
    workflowStatus: 'notStarted',
    eligibility: eligibility.status,
    failedCount: eligibility.failedCount,
    failedCourses: eligibility.failedCourses,
    englishNotPassed: eligibility.englishNotPassed,
    hasIncomplete: eligibility.incompleteCourses.length > 0,
  }
}

test('every advising fixture validates against the models and gives its expected result', async () => {
  const { users, records, courses } = await runFixtures()
  for (const user of users.filter(({ role }) => role === ROLES.ADVISING_STUDENT)) {
    assert.deepEqual(
      outcomeFor(user, records, courses),
      EXPECTED[user.studentId],
      `${user.studentId} ${user.fullName}`,
    )
  }
  assert.equal(
    users.filter(({ role }) => role === ROLES.ADVISING_STUDENT).length,
    Object.keys(EXPECTED).length,
  )
})

test('fixtures are in semester 3+, clearly labelled, and use the student fixture emails', async () => {
  const { users } = await runFixtures()
  for (const user of users) {
    assert.ok(user.currentSemester >= 3, `${user.studentId} is in semester ${user.currentSemester}`)
    assert.ok(user.fullName.startsWith('Req 59 fixture: '), user.fullName)
    assert.match(user.email, /^req59\.[a-z0-9.]+@student\.guc\.edu\.eg$/)
    assert.match(user.studentId, /^59-590\d\d$/)
  }
})

test('one normal student fixture exists for the 404 case, with no advising fields', async () => {
  const { users, records } = await runFixtures()
  const normal = users.filter(({ role }) => role === ROLES.NORMAL_STUDENT)
  assert.equal(normal.length, 1)
  assert.equal(normal[0].studentId, '59-59012')
  assert.equal(normal[0].assignedAdvisor, undefined)
  assert.equal(
    records.some((record) => String(record.student) === String(normal[0]._id)),
    false,
  )
})

test('the probation fixtures also store a matching standing, and the no-GPA one has no GPA', async () => {
  const { users } = await runFixtures()
  const standing = Object.fromEntries(users.map((u) => [u.studentId, u.academicStanding]))
  for (const id of ['59-59001', '59-59003', '59-59009']) assert.equal(standing[id], 'probation')
  assert.equal(standing['59-59002'], 'good')
  assert.equal(users.find((u) => u.studentId === '59-59011').gpa, undefined)
})

test('completed hours count each passed course once', async () => {
  const { users, records, courses } = await runFixtures()
  const student = users.find((u) => u.studentId === '59-59008')
  const passed = new Set(
    records
      .filter((r) => String(r.student) === String(student._id) && r.status === 'passed')
      .map((r) => String(r.course)),
  )
  const expected = courses
    .filter((course) => passed.has(String(course._id)))
    .reduce((sum, course) => sum + course.creditHours, 0)
  assert.equal(student.completedHours, expected)
})

test('CSEN 956 is not required: the eligible fixture has no record for it and is eligible', async () => {
  const { users, records, courses } = await runFixtures()
  const student = users.find((u) => u.studentId === '59-59004')
  const csen956 = courses.find((course) => course.code === 'CSEN 956')
  const studentRecords = records.filter((r) => String(r.student) === String(student._id))
  assert.equal(
    studentRecords.some((r) => String(r.course) === String(csen956._id)),
    false,
  )
  assert.equal(outcomeFor(student, records, courses).eligibility, 'eligible')
})

test('the real Req 56 fixture source places CSEN 956 outside semesters 1-6', () => {
  const source = readFileSync(new URL('./mohy.js', import.meta.url), 'utf8')
  const start = source.indexOf("code: 'CSEN 956'")
  assert.ok(start > 0)
  assert.match(source.slice(start), /curriculum: \[\{ major: MAJORS\.CSEN, semester: null \}\]/)
})

test('existing fixtures are skipped, so nothing is overwritten or duplicated', async () => {
  const { users, records } = await runFixtures({ existing: () => true })
  assert.deepEqual(users, [])
  assert.deepEqual(records, [])
})

test('a course a fixture needs but the catalogue lacks stops the seed with a clear error', async () => {
  mock.method(User, 'exists', async () => false)
  mock.method(Course, 'find', () => ({ select: () => ({ lean: async () => [] }) }))
  mock.method(User, 'create', async (data) => new User(data))
  mock.method(AcademicRecord, 'create', async () => {})
  await assert.rejects(seedAdvisingDetailsFixtures(fakeBase()), /Req 59 fixture requires/)
})

test('the evaluation seed creates no Req 59 fixture', async () => {
  const create = mock.method(User, 'create', async () => {
    throw new Error('A fixture was created during --eval')
  })
  const find = mock.method(Course, 'find', () => {
    throw new Error('Fixtures were built during --eval')
  })
  mock.method(Preference, 'exists', async () => true)
  process.argv.push('--eval')
  try {
    assert.equal(await seed(fakeBase()), false)
  } finally {
    process.argv.pop()
  }
  assert.equal(create.mock.callCount(), 0)
  assert.equal(find.mock.callCount(), 0)
})

test('the fixtures are only seeded inside the non-evaluation branch', () => {
  const source = readFileSync(new URL('./mohy.js', import.meta.url), 'utf8')
  assert.match(
    source,
    /if \(base && !process\.argv\.includes\('--eval'\)\) \{[^}]*await seedAdvisingDetailsFixtures\(base\)[^}]*\}/,
  )
})

// ---------------------------------------------------------------------------
// The Postman collection
// ---------------------------------------------------------------------------

const collection = JSON.parse(
  readFileSync(
    new URL('../../../docs/postman/mohy-requirement-59.postman_collection.json', import.meta.url),
    'utf8',
  ),
)
const testLines = (item) =>
  item.event.filter((event) => event.listen === 'test').flatMap((event) => event.script.exec)

test('Postman expects exactly what the fixtures produce', () => {
  const variable = collection.variable.find(({ key }) => key === 'expectedFixtures')
  assert.deepEqual(JSON.parse(variable.value), EXPECTED)
})

test('Postman has a request with pm.test assertions for every fixture', () => {
  for (const id of Object.keys(EXPECTED)) {
    const url = `{{baseUrl}}/students/{{student${id.slice(-3)}}}/advising-details`
    const item = collection.item.find(
      (entry) =>
        entry.request.url === url &&
        entry.request.method === 'GET' &&
        testLines(entry).some((line) => line.includes(`['${id}']`)),
    )
    assert.ok(item, `no request asserts ${id}`)
    assert.ok(testLines(item).filter((line) => line.startsWith('pm.test(')).length >= 6)
  }
})

test('Postman covers every required access outcome', () => {
  const statuses = new Set(
    collection.item.flatMap((item) =>
      testLines(item).flatMap((line) => line.match(/have\.status\((\d+)\)/)?.[1] ?? []),
    ),
  )
  assert.deepEqual([...statuses].sort(), ['200', '400', '401', '403', '404'])
  for (const item of collection.item) {
    assert.ok(
      testLines(item).some((line) => line.startsWith('pm.test(')),
      item.name,
    )
  }
})

test('every student the collection names is a fixture', () => {
  const fixtureIds = REQ59_FIXTURES.map(({ studentId }) => studentId)
  assert.deepEqual(
    fixtureIds.filter((id) => id !== '59-59012').sort(),
    Object.keys(EXPECTED).sort(),
  )
})
