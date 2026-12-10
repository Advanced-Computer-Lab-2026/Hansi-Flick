import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ADVISING_REASONS, COURSE_RECORD_STATUS as STATUS, MAJORS } from '../constants/index.js'
import {
  CONSTRAINTS,
  GOALS,
  difficultyByCourse,
  parseSuggestionRequest,
  reasonFor,
  suggestFromData,
} from './what-if-suggestions.service.js'

const id = (n) => n.toString(16).padStart(24, '0')
const course = (n, code, semester, creditHours = 6) => ({
  _id: id(n),
  code,
  name: code,
  creditHours,
  curriculum: [{ major: MAJORS.CSEN, semester }],
})
const english = ['AS 102', 'SM 101', 'RPW 401', 'CPS 402'].map((code, i) =>
  course(100 + i, code, 1 + i, 2),
)
// Same hours as the seed: CSEN 501 6h, 605 4h, 603 4h, 701 5h, 703 4h.
const A = course(1, 'CSEN 501', 5)
const B = course(2, 'CSEN 605', 5, 4)
const C = course(3, 'CSEN 603', 6, 4)
const D = course(4, 'CSEN 701', 7, 5)
const E = course(5, 'CSEN 703', 7, 4)
const F = course(6, 'CSEN 801', 8, 4)
const courses = [...english, A, B, C, D, E, F]
const rec = (c, status, grade = null) => ({ course: c._id, status, grade })
const passed = (c) => rec(c, STATUS.PASSED, 2.0)
const failed = (c) => rec(c, STATUS.FAILED, 5.0)
const current = (c) => rec(c, STATUS.CURRENT)

// Fixture 93-93001: semester 7 (judged for 8, allowance 18 on probation), GPA 3.72 over
// 185 hours, three failures (CSEN 501, 605, 603), CSEN 701 and 703 in progress.
const student = (overrides = {}) => ({
  major: MAJORS.CSEN,
  currentSemester: 7,
  gpa: 3.72,
  completedHours: 185,
  advisingReasons: [ADVISING_REASONS.PROBATION],
  ...overrides,
})
const records = [...english.map(passed), failed(A), failed(B), failed(C), current(D), current(E)]
const request = (goal, preferences = {}) => parseSuggestionRequest({ goal, preferences })
const suggest = (goal, preferences, s = student(), recs = records) =>
  suggestFromData(s, request(goal, preferences), { records: recs, courses, stats: [] })
const codes = (suggestion) => suggestion.courses.map((c) => c.code).sort()
const RETAKES = ['CSEN 501', 'CSEN 603', 'CSEN 605']

test('off probation, fewest: 93-93001 gets CSEN 501 alone first, with the grade it needs', () => {
  const result = suggest(GOALS.OFF_PROBATION, { fewest: true })
  const [first] = result.suggestions
  assert.deepEqual(codes(first), ['CSEN 501'])
  assert.equal(first.courses[0].kind, 'retake')
  assert.equal(first.courses[0].letter, 'D')
  assert.equal(first.reason, '1 course, a pass (D) is enough')
  assert.equal(first.projected.probation.status, 'notOnProbation')
})

test('off probation and bachelor: failed courses are not forced into every plan', () => {
  for (const goal of [GOALS.OFF_PROBATION, GOALS.BACHELOR_ELIGIBLE]) {
    const result = suggest(goal, {})
    assert.ok(result.suggestions.some((s) => !RETAKES.every((code) => codes(s).includes(code))))
  }
})

test('bachelor eligible, fewest: one retake leaves two failures, which is allowed', () => {
  const [first] = suggest(GOALS.BACHELOR_ELIGIBLE, { fewest: true }).suggestions
  assert.equal(first.courses.length, 1)
  assert.equal(first.courses[0].kind, 'retake')
  assert.equal(first.projected.bachelorEligible.status, 'eligible')
})

test('out of advising: every failed and unattended course is in every plan, passing', () => {
  const recs = [...records, rec(F, STATUS.UNATTENDED)]
  const result = suggest(GOALS.OUT_OF_ADVISING, {}, student(), recs)
  assert.ok(result.suggestions.length >= 1)
  for (const suggestion of result.suggestions) {
    for (const code of [...RETAKES, 'CSEN 801']) assert.ok(codes(suggestion).includes(code))
    assert.ok(suggestion.courses.every((c) => c.grade <= 4.0))
  }
})

test('out of advising: undeclared major or transfer cannot be reached through grades', () => {
  for (const reason of [ADVISING_REASONS.UNDECLARED_MAJOR, ADVISING_REASONS.TRANSFER]) {
    const result = suggest(GOALS.OUT_OF_ADVISING, {}, student({ advisingReasons: [reason] }))
    assert.equal(result.blockedBy.constraint, CONSTRAINTS.ADVISING_REASON)
    assert.deepEqual(result.suggestions, [])
  }
})

test('top 3 show the trade-off: different size or grade profiles', () => {
  const result = suggest(GOALS.OFF_PROBATION, {}, student({ gpa: 3.78 }))
  assert.equal(result.suggestions.length, 3)
  const profiles = result.suggestions.map((s) => `${s.courses.length}:${s.reason}`)
  assert.equal(new Set(profiles).size, 3)
  for (const s of result.suggestions) assert.ok(s.totalHours <= 18)
})

test('max credit hours is per course; max courses caps the plan size', () => {
  const perCourse = suggest(GOALS.OFF_PROBATION, { maxCreditHours: 5 })
  for (const s of perCourse.suggestions) {
    assert.ok(s.courses.every((c) => c.creditHours <= 5))
    assert.ok(!codes(s).includes('CSEN 501'))
  }
  const forced = suggest(GOALS.OUT_OF_ADVISING, { maxCreditHours: 5 })
  assert.equal(forced.blockedBy.constraint, CONSTRAINTS.MAX_CREDIT_HOURS)
  const byCourses = suggest(GOALS.OUT_OF_ADVISING, { maxCourses: 2 })
  assert.equal(byCourses.blockedBy.constraint, CONSTRAINTS.MAX_COURSES)
  const one = suggest(GOALS.OFF_PROBATION, { maxCourses: 1 })
  assert.ok(one.suggestions.every((s) => s.courses.length <= 1))
})

test('impossible: grades alone cannot lift a very high GPA over many hours', () => {
  const result = suggest(GOALS.OFF_PROBATION, {}, student({ gpa: 4.9, completedHours: 400 }))
  assert.equal(result.reached, false)
  assert.equal(result.blockedBy.constraint, CONSTRAINTS.GRADES)
})

test('400: unknown goal and bad numbers', () => {
  assert.throws(() => parseSuggestionRequest({ goal: 'graduate' }), { statusCode: 400 })
  assert.throws(() => request(GOALS.OFF_PROBATION, { maxCourses: 0 }), { statusCode: 400 })
  assert.throws(() => request(GOALS.OFF_PROBATION, { maxCreditHours: '12' }), {
    statusCode: 400,
  })
  assert.throws(() => request(GOALS.OFF_PROBATION, { easiest: 'yes' }), { statusCode: 400 })
})

test('difficulty: levels from fail rate and average, neutral below the record threshold', () => {
  const difficulty = difficultyByCourse([
    { course: A._id, total: 10, failed: 5, gradeSum: 40 },
    { course: C._id, total: 10, failed: 0, gradeSum: 12 },
    { course: B._id, total: 2, failed: 2, gradeSum: 10 },
  ])
  assert.equal(difficulty(A._id).level, 'hard')
  assert.equal(difficulty(A._id).failRate, 0.5)
  assert.equal(difficulty(C._id).level, 'easy')
  assert.equal(difficulty(B._id).neutral, true)
  assert.equal(
    reasonFor([
      { course: A, grade: 2.7 },
      { course: B, grade: 4.0 },
    ]),
    '2 courses, needs at least C+ in CSEN 501',
  )
})

test('bounded: answers quickly', () => {
  const start = Date.now()
  suggest(GOALS.OFF_PROBATION, { easiest: true })
  suggest(GOALS.OUT_OF_ADVISING, {})
  assert.ok(Date.now() - start < 1000)
})

test('out of advising: an unattended course outside the study plan blocks, without a 400', () => {
  const other = {
    _id: id(300),
    code: 'DMET 501',
    name: 'DMET 501',
    creditHours: 4,
    curriculum: [{ major: MAJORS.DMET, semester: 5 }],
  }
  const recs = [...records, rec(other, STATUS.UNATTENDED)]
  const result = suggestFromData(student(), request(GOALS.OUT_OF_ADVISING), {
    records: recs,
    courses: [...courses, other],
    stats: [],
  })
  assert.equal(result.reached, false)
  assert.equal(result.blockedBy.constraint, CONSTRAINTS.NOT_IN_PLAN)
  assert.match(result.blockedBy.message, /DMET 501/)
})
