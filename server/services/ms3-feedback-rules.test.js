import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  COURSE_RECORD_STATUS as STATUS,
  MAJORS,
  SCHEDULE_STATUS,
  SEASONS,
} from '../constants/index.js'
import { buildWhatIfOptions } from './academic-projection.service.js'
import { checkTermCourses, planTermChoices } from './recovery-plan.service.js'
import { scheduleActions } from './schedule-processing.service.js'

// Owner: Layal (MS3 feedback fixes). The rules added after MS3 testing: a course whose
// required courses aren't passed can't be planned, one open recovery plan per semester,
// and a schedule waiting for student review can be reopened as a draft.

const ID = {
  arch: 'aaaaaaaaaaaaaaaaaaaaaaa1', // CSEN 601, semester 6
  micro: 'aaaaaaaaaaaaaaaaaaaaaaa2', // CSEN 702, semester 7, needs CSEN 601
  algo: 'aaaaaaaaaaaaaaaaaaaaaaa3', // CSEN 703, semester 7, no requirement
  winter: 'ddddddddddddddddddddddd1',
  spring: 'ddddddddddddddddddddddd2',
}
const csen = (semester) => [{ major: MAJORS.CSEN, semester }]
const arch = { _id: ID.arch, code: 'CSEN 601', creditHours: 6, curriculum: csen(6) }
const micro = {
  _id: ID.micro,
  code: 'CSEN 702',
  creditHours: 5,
  curriculum: csen(7),
  prerequisites: [ID.arch],
}
const algo = { _id: ID.algo, code: 'CSEN 703', creditHours: 4, curriculum: csen(7) }
const courses = [arch, micro, algo]
const student = { major: MAJORS.CSEN, currentSemester: 7, gpa: 3.85, completedHours: 120 }
const winter = { _id: ID.winter, season: SEASONS.WINTER }
const entry = (course) => ({ course, isRetake: false, targetGrade: 2.0 })

test('addable courses list the required courses the student has not passed', () => {
  const options = buildWhatIfOptions(student, {
    records: [{ course: ID.arch, status: STATUS.FAILED, grade: 5.0 }],
    courses,
  })
  const byCode = Object.fromEntries(options.addable.map((course) => [course.code, course]))
  assert.deepEqual(byCode['CSEN 702'].missingPrerequisites, ['CSEN 601'])
  assert.deepEqual(byCode['CSEN 703'].missingPrerequisites, [])
})

test('a passed required course unblocks the course', () => {
  const options = buildWhatIfOptions(student, {
    records: [{ course: ID.arch, status: STATUS.PASSED, grade: 2.0 }],
    courses,
  })
  const microOption = options.addable.find((course) => course.code === 'CSEN 702')
  assert.deepEqual(microOption.missingPrerequisites, [])
})

test('a plan cannot include a course whose required course is not passed', () => {
  const data = { courses, records: [{ course: ID.arch, status: STATUS.FAILED, grade: 5.0 }] }
  assert.throws(
    () => checkTermCourses(student, winter, [entry(ID.micro)], data),
    (error) =>
      error.statusCode === 400 && /CSEN 702 needs CSEN 601 passed first/.test(error.message),
  )
  // A course with no requirement is fine.
  assert.doesNotThrow(() => checkTermCourses(student, winter, [entry(ID.algo)], data))
})

test('a plan can include the course once its required course is passed', () => {
  const data = { courses, records: [{ course: ID.arch, status: STATUS.PASSED, grade: 2.0 }] }
  assert.doesNotThrow(() => checkTermCourses(student, winter, [entry(ID.micro)], data))
})

test('a course the student already took (a retake) is not blocked again', () => {
  const data = {
    courses,
    records: [
      { course: ID.arch, status: STATUS.FAILED, grade: 5.0 },
      { course: ID.micro, status: STATUS.FAILED, grade: 5.0 },
    ],
  }
  assert.doesNotThrow(() => checkTermCourses(student, winter, [entry(ID.micro)], data))
})

test('a course taught in the other season is blocked, unless the student is taking it now', () => {
  // CSEN 601 is a semester-6 (spring) course; a winter plan can't add it…
  const none = { courses, records: [] }
  assert.throws(
    () => checkTermCourses(student, winter, [entry(ID.arch)], none),
    (error) => error.statusCode === 400 && /only taught in Spring/i.test(error.message),
  )
  // …but a student taking it this term can keep it in the plan.
  const taking = { courses, records: [{ course: ID.arch, status: STATUS.CURRENT }] }
  assert.doesNotThrow(() => checkTermCourses(student, winter, [entry(ID.arch)], taking))
})

test('one open plan per semester: only the semester with a plan is taken', () => {
  const now = new Date('2026-12-12T10:00:00Z')
  const terms = [
    { _id: ID.winter, academicYear: '2026/2027', season: SEASONS.WINTER, termStart: '2026-09-01' },
    { _id: ID.spring, academicYear: '2026/2027', season: SEASONS.SPRING, termStart: '2027-02-01' },
  ]
  const choices = planTermChoices(terms, new Set([ID.spring]), now)
  assert.deepEqual(
    choices.map((choice) => [choice.season, choice.started, choice.hasOpenPlan]),
    [
      [SEASONS.WINTER, true, false],
      [SEASONS.SPRING, false, true],
    ],
  )
})

const validation = { validForReview: true, validForProcessing: true }

test('a schedule waiting for student review can be reopened as a draft', () => {
  const ready = { status: SCHEDULE_STATUS.READY_FOR_STUDENT_REVIEW }
  assert.equal(scheduleActions(ready, validation, null).reopen.allowed, true)
  const processed = { status: SCHEDULE_STATUS.PROCESSED }
  assert.equal(scheduleActions(processed, validation, null).reopen.allowed, true)
})

test('a schedule waiting for review with pending slot-change requests cannot be reopened', () => {
  const ready = { status: SCHEDULE_STATUS.READY_FOR_STUDENT_REVIEW }
  const blocked = scheduleActions(ready, validation, null, 1).reopen
  assert.equal(blocked.allowed, false)
  assert.match(blocked.reason, /pending slot-change requests/)
  const processed = { status: SCHEDULE_STATUS.PROCESSED }
  assert.equal(scheduleActions(processed, validation, null, 1).reopen.allowed, true)
})

test('a draft cannot be reopened, and says why', () => {
  const { reopen } = scheduleActions({ status: SCHEDULE_STATUS.DRAFT }, validation, null)
  assert.equal(reopen.allowed, false)
  assert.match(reopen.reason, /processed or ready-for-review/)
})

test('only the assigned Advisor or a Coordinator can reopen', () => {
  const ready = { status: SCHEDULE_STATUS.READY_FOR_STUDENT_REVIEW }
  const reason = 'Only the assigned Advisor or a Coordinator can change this schedule'
  const { reopen } = scheduleActions(ready, validation, reason)
  assert.equal(reopen.allowed, false)
  assert.equal(reopen.reason, reason)
})
