import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ADVISING_REASONS, COURSE_RECORD_STATUS as STATUS, MAJORS } from '../constants/index.js'
import { CURRICULUM } from '../seed/data/curriculum.js'
import {
  BACHELOR_ELIGIBILITY,
  ENGLISH_COURSE_CODES,
  getAdvisingReasons,
  getAllowance,
  getBachelorEligibility,
  getProbation,
} from './advising-details.service.js'

const { ELIGIBLE, NOT_ELIGIBLE, CANNOT_BE_DETERMINED } = BACHELOR_ELIGIBILITY

// ---------------------------------------------------------------------------
// Probation and allowance
// ---------------------------------------------------------------------------

test('semesters 1-2 are never on probation and have no allowance, whatever the GPA', () => {
  for (const [semester, gpa] of [
    [1, 4.0],
    [2, 3.7],
    [1, 5.0],
    [2, 1.0],
  ]) {
    assert.equal(getProbation(semester, gpa).probation, false)
    const result = getAllowance(semester, gpa)
    assert.equal(result.allowance, null)
    assert.equal(result.standardAllowance, null)
    assert.equal(result.note, 'Not defined for this semester')
    assert.equal(result.reduced, false)
  }
})

test('semester 3 probation boundary is GPA 3.70, inclusive', () => {
  assert.equal(getProbation(3, 3.69).probation, false)
  assert.equal(getAllowance(3, 3.69).allowance, 34)

  assert.equal(getProbation(3, 3.7).probation, true)
  assert.equal(getAllowance(3, 3.7).allowance, 26)

  assert.equal(getProbation(3, 3.71).probation, true)
  assert.equal(getAllowance(3, 3.71).allowance, 26)
})

test('standard allowance for each semester band', () => {
  for (const [semester, hours] of [
    [3, 34],
    [4, 34],
    [5, 30],
    [6, 30],
    [7, 28],
    [8, 24],
    [9, 24],
    [10, 24],
  ]) {
    const result = getAllowance(semester, 2.0)
    assert.equal(result.allowance, hours, `semester ${semester}`)
    assert.equal(result.standardAllowance, hours, `semester ${semester}`)
    assert.equal(result.reduced, false)
    assert.equal(result.increaseBlocked, false)
    assert.equal(result.note, null)
  }
})

test('allowance changes on each side of every border', () => {
  for (const [lower, upper, lowerHours, upperHours] of [
    [2, 3, null, 34],
    [4, 5, 34, 30],
    [6, 7, 30, 28],
    [7, 8, 28, 24],
  ]) {
    assert.equal(getAllowance(lower, 2.0).allowance, lowerHours, `semester ${lower}`)
    assert.equal(getAllowance(upper, 2.0).allowance, upperHours, `semester ${upper}`)
  }
})

test('probation takes 25% off, rounds up, and blocks any increase in every band', () => {
  for (const [semester, standard, reduced] of [
    [3, 34, 26],
    [4, 34, 26],
    [5, 30, 23],
    [6, 30, 23],
    [7, 28, 21],
    [8, 24, 18],
    [10, 24, 18],
  ]) {
    const result = getAllowance(semester, 3.7)
    assert.equal(result.allowance, reduced, `semester ${semester}`)
    assert.equal(result.standardAllowance, standard, `semester ${semester}`)
    assert.equal(result.reduced, true)
    assert.equal(result.increaseBlocked, true)
    assert.ok(result.allowance < result.standardAllowance)
  }
})

test('semester 3+ with no GPA: probation is unknown and the standard allowance has a note', () => {
  for (const gpa of [null, undefined]) {
    assert.deepEqual(getProbation(5, gpa), {
      probation: null,
      note: 'GPA missing, cannot determine probation',
    })
    assert.deepEqual(getAllowance(5, gpa), {
      allowance: 30,
      standardAllowance: 30,
      reduced: false,
      increaseBlocked: false,
      note: 'May be reduced if the student is on probation',
    })
  }
})

test('semesters 1-2 with no GPA are still not on probation and have no allowance', () => {
  assert.deepEqual(getProbation(2, null), { probation: false, note: null })
  assert.equal(getAllowance(2, null).allowance, null)
  assert.equal(getAllowance(2, null).note, 'Not defined for this semester')
})

// ---------------------------------------------------------------------------
// Advising reasons
// ---------------------------------------------------------------------------

test('each advising reason is returned as stored', () => {
  for (const reason of Object.values(ADVISING_REASONS)) {
    assert.deepEqual(getAdvisingReasons({ advisingReasons: [reason] }), [reason])
  }
})

test('a student with several reasons gets all of them, in stored order', () => {
  const advisingReasons = [
    ADVISING_REASONS.PROBATION,
    ADVISING_REASONS.MORE_THAN_TWO_FAILED,
    ADVISING_REASONS.TRANSFER,
  ]
  assert.deepEqual(getAdvisingReasons({ advisingReasons }), advisingReasons)
})

test('no stored reasons gives an empty list', () => {
  assert.deepEqual(getAdvisingReasons({ advisingReasons: [] }), [])
  assert.deepEqual(getAdvisingReasons({}), [])
})

test('a stored probation reason is kept even when the GPA says otherwise', () => {
  const student = { advisingReasons: [ADVISING_REASONS.PROBATION], gpa: 2.0 }
  assert.deepEqual(getAdvisingReasons(student), [ADVISING_REASONS.PROBATION])
  assert.equal(getProbation(5, student.gpa).probation, false)
})

// ---------------------------------------------------------------------------
// Bachelor eligibility
// ---------------------------------------------------------------------------

const placement = (semester, majors = [MAJORS.CSEN, MAJORS.DMET]) =>
  majors.map((major) => ({ major, semester }))
const catalogueCourse = (code, curriculum) => ({
  _id: code,
  code,
  name: `${code} name`,
  curriculum,
})
const summary = (code, semester) => ({ code, name: `${code} name`, semester })

const CATALOGUE = [
  catalogueCourse('AS 102', placement(1)),
  catalogueCourse('SM 101', placement(2)),
  catalogueCourse('RPW 401', placement(3)),
  catalogueCourse('CPS 402', placement(4)),
  catalogueCourse('CSEN 102', placement(1)),
  catalogueCourse('MATH 103', placement(1)),
  catalogueCourse('DE 101', placement(1)),
  catalogueCourse('CSEN 202', placement(2)),
  catalogueCourse('CSEN 301', placement(3)),
  catalogueCourse('CSEN 401', placement(4)),
  catalogueCourse('CSEN 501', placement(5)),
  catalogueCourse('CSEN 601', placement(6)),
  // Later and unplaced courses are never required.
  catalogueCourse('CSEN 701', placement(7)),
  catalogueCourse('CSEN 901', placement(9)),
  catalogueCourse('ELEC 001', placement(null)),
  // The same course in different semesters per major, as in the real curriculum.
  catalogueCourse('DMET 502', [
    { major: MAJORS.DMET, semester: 5 },
    { major: MAJORS.CSEN, semester: 7 },
  ]),
]
const REQUIRED = {
  [MAJORS.CSEN]: CATALOGUE.filter(({ curriculum }) =>
    curriculum.some((p) => p.major === MAJORS.CSEN && p.semester !== null && p.semester <= 6),
  ).map(({ code }) => code),
  [MAJORS.DMET]: CATALOGUE.filter(({ curriculum }) =>
    curriculum.some((p) => p.major === MAJORS.DMET && p.semester !== null && p.semester <= 6),
  ).map(({ code }) => code),
}

const attempt = (course, status) => ({ course, status })

// Everything required for the major is passed, except the courses in `overrides`,
// each replaced by the listed attempts ([] means never taken).
const check = (overrides = {}, { major = MAJORS.CSEN, extra = [] } = {}) => {
  const records = REQUIRED[major].flatMap((code) =>
    code in overrides
      ? overrides[code].map((status) => attempt(code, status))
      : [attempt(code, STATUS.PASSED)],
  )
  return getBachelorEligibility({ major, records: [...records, ...extra], courses: CATALOGUE })
}

const assertEligible = (result, failedCount) => {
  assert.equal(result.status, ELIGIBLE, result.reasons.join('; '))
  assert.deepEqual(result.reasons, [])
  assert.equal(result.failedCount, failedCount)
}
const assertNotEligible = (result, expectedReason) => {
  assert.equal(result.status, NOT_ELIGIBLE)
  assert.ok(
    result.reasons.some((reason) => reason.includes(expectedReason)),
    `expected "${expectedReason}" in: ${result.reasons.join('; ')}`,
  )
}

test('0, 1 and 2 unresolved failed semester 1-6 courses are eligible', () => {
  assertEligible(check(), 0)
  assertEligible(check({ 'CSEN 102': [STATUS.FAILED] }), 1)
  assertEligible(check({ 'CSEN 102': [STATUS.FAILED], 'CSEN 202': [STATUS.FAILED] }), 2)
})

test('3 unresolved failed semester 1-6 courses are not eligible', () => {
  const result = check({
    'CSEN 102': [STATUS.FAILED],
    'CSEN 202': [STATUS.FAILED],
    'CSEN 301': [STATUS.FAILED],
  })
  assertNotEligible(result, '3 unresolved failed')
  assert.equal(result.failedCount, 3)
})

test('a course failed then passed is resolved and does not count', () => {
  const result = check({
    'CSEN 102': [STATUS.FAILED, STATUS.PASSED],
    'CSEN 202': [STATUS.FAILED, STATUS.FAILED, STATUS.PASSED],
    'CSEN 301': [STATUS.FAILED, STATUS.PASSED],
  })
  assertEligible(result, 0)
})

test('a course failed several times counts as one failed course', () => {
  assertEligible(check({ 'CSEN 102': [STATUS.FAILED, STATUS.FAILED, STATUS.FAILED] }), 1)
})

test('1 failed course being retaken is eligible', () => {
  assertEligible(check({ 'CSEN 102': [STATUS.FAILED, STATUS.CURRENT] }), 1)
})

test('2 failed courses with one being retaken are eligible', () => {
  const result = check({
    'CSEN 102': [STATUS.FAILED, STATUS.CURRENT],
    'CSEN 202': [STATUS.FAILED],
  })
  assertEligible(result, 2)
})

test('3 failed courses with one being retaken are not eligible', () => {
  const result = check({
    'CSEN 102': [STATUS.FAILED, STATUS.CURRENT],
    'CSEN 202': [STATUS.FAILED],
    'CSEN 301': [STATUS.FAILED],
  })
  assertNotEligible(result, '3 unresolved failed')
  assert.equal(result.failedCount, 3)
})

test('a failed course that also has an unattended attempt counts as one failure, not a blocker', () => {
  assertEligible(check({ 'CSEN 102': [STATUS.FAILED, STATUS.UNATTENDED] }), 1)
  assertEligible(check({ 'CSEN 102': [STATUS.UNATTENDED, STATUS.FAILED] }), 1)
})

test('a failed semester 7 course does not affect eligibility', () => {
  assertEligible(check({}, { extra: [attempt('CSEN 701', STATUS.FAILED)] }), 0)
})

test('later-semester and elective failures do not add to the failed count', () => {
  const result = check(
    { 'CSEN 102': [STATUS.FAILED], 'CSEN 202': [STATUS.FAILED] },
    {
      extra: [
        attempt('CSEN 701', STATUS.FAILED),
        attempt('CSEN 901', STATUS.FAILED),
        attempt('ELEC 001', STATUS.FAILED),
      ],
    },
  )
  assertEligible(result, 2)
})

test('a semester 1-6 course that was never failed and never passed blocks eligibility', () => {
  for (const [label, attempts] of [
    ['never taken', []],
    ['unattended only', [STATUS.UNATTENDED]],
    ['in progress only', [STATUS.CURRENT]],
    ['unattended then in progress', [STATUS.UNATTENDED, STATUS.CURRENT]],
  ]) {
    const result = check({ 'CSEN 501': attempts })
    assert.equal(result.status, NOT_ELIGIBLE, label)
    assert.deepEqual(result.reasons, ['Semester 1–6 course not completed: CSEN 501'], label)
    assert.equal(result.failedCount, 0, label)
  }
})

test('a missing RPW blocks eligibility', () => {
  assertNotEligible(check({ 'RPW 401': [] }), 'RPW 401')
})

test('every other missing English course blocks eligibility', () => {
  for (const code of ['AS 102', 'SM 101', 'CPS 402']) {
    assertNotEligible(check({ [code]: [] }), code)
  }
})

test('English must be passed: a failed, retaken, unattended or current attempt is not enough', () => {
  for (const attempts of [
    [STATUS.FAILED],
    [STATUS.FAILED, STATUS.CURRENT],
    [STATUS.UNATTENDED],
    [STATUS.CURRENT],
  ]) {
    assertNotEligible(check({ 'RPW 401': attempts }), 'English course not completed: RPW 401')
  }
})

test('a failed English course blocks even with no other failures, and is not in the failed count', () => {
  const result = check({ 'AS 102': [STATUS.FAILED] })
  assertNotEligible(result, 'AS 102')
  assert.equal(result.failedCount, 0)
})

test('an English course passed after failing counts as complete', () => {
  assertEligible(check({ 'RPW 401': [STATUS.FAILED, STATUS.PASSED] }), 0)
})

test('an English course missing from the catalogue is not treated as complete', () => {
  const result = getBachelorEligibility({
    major: MAJORS.CSEN,
    records: REQUIRED[MAJORS.CSEN].map((code) => attempt(code, STATUS.PASSED)),
    courses: CATALOGUE.filter(({ code }) => code !== 'RPW 401'),
  })
  assertNotEligible(result, 'RPW 401')
})

test("semester 1-6 courses come from the student's own major", () => {
  // DMET 502 is semester 7 for CSEN: not required, and failing it doesn't count.
  assertEligible(check(), 0)
  assertEligible(check({}, { extra: [attempt('DMET 502', STATUS.FAILED)] }), 0)

  // It is semester 5 for DMET: required, and a failure counts.
  assertEligible(check({}, { major: MAJORS.DMET }), 0)
  assertEligible(check({ 'DMET 502': [STATUS.FAILED] }, { major: MAJORS.DMET }), 1)
  assertNotEligible(
    check({ 'DMET 502': [] }, { major: MAJORS.DMET }),
    'Semester 1–6 course not completed: DMET 502',
  )
})

test('an undeclared or missing major cannot be determined, whatever the records say', () => {
  for (const major of [MAJORS.UNDECLARED, undefined, null]) {
    const result = getBachelorEligibility({
      major,
      records: CATALOGUE.map(({ code }) => attempt(code, STATUS.PASSED)),
      courses: CATALOGUE,
    })
    assert.equal(result.status, CANNOT_BE_DETERMINED)
    assert.equal(result.failedCount, null)
    assert.equal(result.reasons.length, 1)
  }
})

test('transfer students are judged only on the records in the system', () => {
  // No special handling: credited courses with no record count as never taken.
  assertNotEligible(check({ 'CSEN 102': [], 'MATH 103': [] }), 'CSEN 102')
  assertEligible(check(), 0)
})

test('records with a populated course are read the same as records with an ID', () => {
  const records = REQUIRED[MAJORS.CSEN].map((code) => ({
    course: { _id: code, code },
    status: STATUS.PASSED,
  }))
  const result = getBachelorEligibility({ major: MAJORS.CSEN, records, courses: CATALOGUE })
  assertEligible(result, 0)
})

// ---------------------------------------------------------------------------
// The real curriculum
// ---------------------------------------------------------------------------

test('the English list matches the real curriculum, within semesters 1-6 for both majors', () => {
  assert.deepEqual([...ENGLISH_COURSE_CODES].sort(), ['AS 102', 'CPS 402', 'RPW 401', 'SM 101'])
  for (const code of ENGLISH_COURSE_CODES) {
    const course = CURRICULUM.find((entry) => entry.code === code)
    assert.ok(course, `${code} is missing from the curriculum`)
    for (const major of [MAJORS.CSEN, MAJORS.DMET]) {
      const semester = course.curriculum.find((p) => p.major === major)?.semester
      assert.ok(semester >= 1 && semester <= 6, `${code} for ${major}`)
    }
  }
})

test('against the real curriculum: complete is eligible and each failure rule still holds', () => {
  const courses = CURRICULUM.map(({ code, curriculum }) => catalogueCourse(code, curriculum))
  for (const major of [MAJORS.CSEN, MAJORS.DMET]) {
    const plan = courses.filter(({ curriculum }) =>
      curriculum.some((p) => p.major === major && p.semester <= 6),
    )
    const nonEnglish = plan
      .map(({ code }) => code)
      .filter((code) => !ENGLISH_COURSE_CODES.includes(code))
    const run = (failed) =>
      getBachelorEligibility({
        major,
        courses,
        records: plan.map(({ code }) =>
          attempt(code, failed.includes(code) ? STATUS.FAILED : STATUS.PASSED),
        ),
      })

    assertEligible(run([]), 0)
    assertEligible(run(nonEnglish.slice(0, 2)), 2)
    assertNotEligible(run(nonEnglish.slice(0, 3)), '3 unresolved failed')
    assertNotEligible(run(['RPW 401']), 'RPW 401')
  }
})

// ---------------------------------------------------------------------------
// The lists behind the UI summary
// ---------------------------------------------------------------------------

test('the eligibility lists name each course, sorted, under the right heading', () => {
  const result = check({
    'RPW 401': [],
    'AS 102': [STATUS.FAILED],
    'CSEN 501': [STATUS.UNATTENDED],
    'CSEN 301': [],
    'CSEN 202': [STATUS.FAILED, STATUS.CURRENT],
    'CSEN 102': [STATUS.FAILED],
  })
  assert.equal(result.status, NOT_ELIGIBLE)
  assert.deepEqual(result.englishNotPassed, [summary('AS 102', 1), summary('RPW 401', 3)])
  assert.deepEqual(result.incompleteCourses, [summary('CSEN 301', 3), summary('CSEN 501', 5)])
  assert.deepEqual(result.failedCourses, [summary('CSEN 102', 1), summary('CSEN 202', 2)])
  assert.equal(result.failedCount, 2)
})

test('an eligible student with allowed failures still lists them, with the other lists empty', () => {
  const result = check({ 'CSEN 102': [STATUS.FAILED] })
  assertEligible(result, 1)
  assert.deepEqual(result.failedCourses, [summary('CSEN 102', 1)])
  assert.deepEqual(result.englishNotPassed, [])
  assert.deepEqual(result.incompleteCourses, [])
})

test('an undeclared major has empty lists, since nothing was checked', () => {
  const result = getBachelorEligibility({ major: MAJORS.UNDECLARED, courses: CATALOGUE })
  assert.deepEqual(result.failedCourses, [])
  assert.deepEqual(result.englishNotPassed, [])
  assert.deepEqual(result.incompleteCourses, [])
})

test('courses sort by semester first, then code', () => {
  const result = check({
    'CSEN 601': [STATUS.FAILED],
    'CSEN 102': [STATUS.FAILED],
    'MATH 103': [STATUS.FAILED],
    'CSEN 501': [],
    'DE 101': [],
  })
  assert.deepEqual(
    result.failedCourses.map(({ code }) => code),
    ['CSEN 102', 'MATH 103', 'CSEN 601'],
  )
  assert.deepEqual(
    result.incompleteCourses.map(({ code }) => code),
    ['DE 101', 'CSEN 501'],
  )
})

test("a course's semester is its placement in the student's own major", () => {
  const dmet = check({ 'DMET 502': [STATUS.FAILED] }, { major: MAJORS.DMET })
  assert.deepEqual(dmet.failedCourses, [summary('DMET 502', 5)])

  const courses = [
    catalogueCourse('CSEN 999', [
      { major: MAJORS.CSEN, semester: 2 },
      { major: MAJORS.DMET, semester: 6 },
    ]),
  ]
  const incompleteIn = (major) =>
    getBachelorEligibility({ major, courses }).incompleteCourses[0].semester
  assert.equal(incompleteIn(MAJORS.CSEN), 2)
  assert.equal(incompleteIn(MAJORS.DMET), 6)
})

test('English keeps its own order for the summary, not semester order', () => {
  const result = check({ 'RPW 401': [], 'CPS 402': [] })
  assert.deepEqual(result.englishNotPassed, [summary('CPS 402', 4), summary('RPW 401', 3)])
})

test('an English course missing from the catalogue is listed with no name or semester', () => {
  const result = getBachelorEligibility({
    major: MAJORS.CSEN,
    records: [],
    courses: CATALOGUE.filter(({ code }) => code !== 'RPW 401'),
  })
  assert.deepEqual(
    result.englishNotPassed.find(({ code }) => code === 'RPW 401'),
    { code: 'RPW 401', name: null, semester: null },
  )
})

test('a course with no name is still listed, with a null name', () => {
  const courses = [{ _id: 'X', code: 'CSEN 999', curriculum: placement(2) }]
  assert.deepEqual(getBachelorEligibility({ major: MAJORS.CSEN, courses }).incompleteCourses, [
    { code: 'CSEN 999', name: null, semester: 2 },
  ])
})

test('the reason sentences still use course codes', () => {
  const { reasons } = check({ 'RPW 401': [], 'CSEN 501': [] })
  assert.deepEqual(reasons, [
    'English course not completed: RPW 401',
    'Semester 1–6 course not completed: CSEN 501',
  ])
})
