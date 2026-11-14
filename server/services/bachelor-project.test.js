import assert from 'node:assert/strict'
import { test } from 'node:test'
import mongoose from 'mongoose'
import { COURSE_RECORD_STATUS, COURSE_TYPES, SCHEDULE_STATUS } from '../constants/index.js'
import { CURRICULUM } from '../seed/data/curriculum.js'
import {
  BACHELOR_COURSE_LIMITS,
  BACHELOR_SEASONS,
  checkCourseMix,
  checkCoursesAvailable,
  checkCoursesInMajor,
  editBlockedReason,
  parseBachelorProjectInput,
  summarizeAttempts,
} from './bachelor-project.service.js'

// Req 60: the pure rules, no database.
const id = () => String(new mongoose.Types.ObjectId())
const byCode = (code) => {
  const course = CURRICULUM.find((entry) => entry.code === code)
  assert.ok(course, `${code} is in the curriculum`)
  return { _id: id(), ...course }
}
const rejects400 = (fn, pattern) =>
  assert.throws(fn, (error) => error.statusCode === 400 && pattern.test(error.message))

test('season: exactly winter or spring; anything else is rejected', () => {
  assert.deepEqual(BACHELOR_SEASONS, ['winter', 'spring'])
  for (const season of ['winter', 'spring']) {
    assert.equal(parseBachelorProjectInput({ season }).season, season)
  }
  for (const season of [undefined, null, '']) {
    rejects400(() => parseBachelorProjectInput({ season }), /Choose Winter or Spring/)
  }
  for (const season of ['summer', 'Winter', 'WINTER', 'Spring', 'fall', ' winter', 7, ['winter']]) {
    rejects400(() => parseBachelorProjectInput({ season }), /Season must be one of/)
  }
  rejects400(() => parseBachelorProjectInput(undefined), /Choose Winter or Spring/)
})

test('courses: optional list of distinct course IDs, at most four', () => {
  assert.deepEqual(parseBachelorProjectInput({ season: 'winter' }).courses, [])
  const ids = [id(), id(), id(), id()]
  for (let count = 0; count <= 4; count++) {
    assert.equal(
      parseBachelorProjectInput({ season: 'winter', courses: ids.slice(0, count) }).courses.length,
      count,
    )
  }
  rejects400(
    () => parseBachelorProjectInput({ season: 'winter', courses: [...ids, id()] }),
    /At most 4 courses/,
  )
  rejects400(
    () => parseBachelorProjectInput({ season: 'winter', courses: [ids[0], ids[0]] }),
    /more than once/,
  )
  rejects400(
    () => parseBachelorProjectInput({ season: 'winter', courses: ['nope'] }),
    /valid course ID/,
  )
  rejects400(
    () => parseBachelorProjectInput({ season: 'winter', courses: ids[0] }),
    /list of course IDs/,
  )
  rejects400(() => parseBachelorProjectInput({ season: 'winter', courses: [{}] }), /valid course/)
})

test('field errors name the field for inline display', () => {
  try {
    parseBachelorProjectInput({ season: 'summer', courses: 'x' })
    assert.fail('should throw')
  } catch (error) {
    assert.deepEqual(
      error.errors.map((e) => e.field),
      ['season', 'courses'],
    )
  }
})

test('limits are 4 total, 2 core and 2 humanities', () => {
  assert.deepEqual(
    { ...BACHELOR_COURSE_LIMITS },
    { total: 4, [COURSE_TYPES.CORE]: 2, [COURSE_TYPES.HUMA]: 2 },
  )
})

test('every humanities course named in req 60 is huma in the catalogue', () => {
  const humanities = CURRICULUM.filter((course) => course.courseType === COURSE_TYPES.HUMA)
  const names = humanities.map((course) => course.name).sort()
  assert.deepEqual(names, [
    'German 1',
    'German 2',
    'German 3',
    'German 4',
    'Introduction to Management',
    'Project Management',
    'Seminar',
  ])
  // English courses (including RPW) are not humanities.
  for (const code of ['AS 102', 'SM 101', 'CPS 402', 'RPW 401']) {
    assert.equal(byCode(code).courseType, COURSE_TYPES.CORE)
  }
})

test('within limits: 0-4 courses, up to 2 core + 2 humanities', () => {
  const [c1, c2] = [byCode('CSEN 701'), byCode('CSEN 702')]
  const [h1, h2] = [byCode('SEM 1001'), byCode('HUMA 1001')]
  for (const picks of [
    [],
    [c1],
    [h1],
    [c1, h1],
    [c1, c2],
    [h1, h2],
    [c1, c2, h1],
    [c1, c2, h1, h2],
  ]) {
    assert.doesNotThrow(() => checkCourseMix(picks))
  }
})

test('each humanities course counts as one of the two humanities', () => {
  for (const code of [
    'DE 101',
    'DE 202',
    'DE 303',
    'DE 404',
    'SEM 1001',
    'MNGT 601',
    'HUMA 1001',
  ]) {
    const picks = [byCode(code), byCode(code === 'SEM 1001' ? 'HUMA 1001' : 'SEM 1001')]
    picks.push(byCode(code === 'MNGT 601' ? 'DE 404' : 'MNGT 601'))
    rejects400(() => checkCourseMix(picks), /At most 2 humanities courses .*\(3 selected\)/)
  }
})

test('any other course counts as core, not humanities', () => {
  for (const code of ['AS 102', 'RPW 401', 'CSEN 1001']) {
    const picks = [byCode('CSEN 701'), byCode('CSEN 702'), byCode(code)]
    rejects400(() => checkCourseMix(picks), /At most 2 core courses .*\(3 selected\)/)
  }
})

test('a third core or third humanities course is rejected', () => {
  const core = ['CSEN 701', 'CSEN 702', 'CSEN 703'].map(byCode)
  const huma = ['SEM 1001', 'HUMA 1001', 'DE 404'].map(byCode)
  rejects400(() => checkCourseMix([...core, huma[0]]), /At most 2 core/)
  rejects400(() => checkCourseMix([core[0], ...huma]), /At most 2 humanities/)
})

test('electives are not allowed with the project (A5)', () => {
  const elective = { _id: id(), code: 'CSEN 1101', courseType: COURSE_TYPES.ELECTIVE }
  rejects400(() => checkCourseMix([elective]), /CSEN 1101 is not a core or humanities course/)
})

test('attempts: a pass completes a course; a failed course without a pass is a repeat', () => {
  const [a, b, c, d] = [id(), id(), id(), id()]
  const { FAILED, PASSED, CURRENT, UNATTENDED } = COURSE_RECORD_STATUS
  const { passed, failed } = summarizeAttempts([
    { course: a, status: FAILED },
    { course: a, status: PASSED },
    { course: { _id: b }, status: FAILED },
    { course: c, status: CURRENT },
    { course: d, status: UNATTENDED },
  ])
  assert.deepEqual([...passed], [a])
  assert.deepEqual([...failed], [b])
})

test('completed courses and courses already on the schedule are rejected', () => {
  const course = byCode('CSEN 701')
  const none = new Set()
  assert.doesNotThrow(() =>
    checkCoursesAvailable([course], { passed: none, scheduledCourseIds: none }),
  )
  assert.throws(
    () =>
      checkCoursesAvailable([course], { passed: new Set([course._id]), scheduledCourseIds: none }),
    (error) => error.statusCode === 409 && /already completed/.test(error.message),
  )
  assert.throws(
    () =>
      checkCoursesAvailable([course], { passed: none, scheduledCourseIds: new Set([course._id]) }),
    (error) => error.statusCode === 409 && /already on this schedule/.test(error.message),
  )
})

test('only a draft schedule can be changed (A7, A10)', () => {
  assert.match(editBlockedReason(null), /Create a draft schedule/)
  assert.equal(editBlockedReason({ status: SCHEDULE_STATUS.DRAFT }), null)
  assert.match(
    editBlockedReason({ status: SCHEDULE_STATUS.READY_FOR_STUDENT_REVIEW }),
    /ready for student review\. Reopen it as a draft/,
  )
  assert.match(
    editBlockedReason({ status: SCHEDULE_STATUS.PROCESSED }),
    /processed\. Reopen it as a draft/,
  )
})

test('picked courses must be in the student’s study plan', () => {
  assert.doesNotThrow(() =>
    checkCoursesInMajor([byCode('CSEN 703'), byCode('SEM 1001'), byCode('CSEN 701')], 'CSEN'),
  )
  rejects400(
    () => checkCoursesInMajor([byCode('DMET 702')], 'CSEN'),
    /DMET 702 is not in the CSEN study plan/,
  )
  rejects400(
    () => checkCoursesInMajor([byCode('CSEN 703')], 'DMET'),
    /CSEN 703 is not in the DMET study plan/,
  )
})

test('unattended courses are priced as new, not repeats', () => {
  const course = id()
  const { failed } = summarizeAttempts([{ course, status: COURSE_RECORD_STATUS.UNATTENDED }])
  assert.equal(failed.has(course), false)
})
