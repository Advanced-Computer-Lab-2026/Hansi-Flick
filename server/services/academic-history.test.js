import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  COURSE_RECORD_STATUS as STATUS,
  COURSE_TYPES,
  MAJORS,
  RECORD_SEASONS,
  SEASONS,
} from '../constants/index.js'
import { buildAcademicHistory } from './academic-history.service.js'

const student = {
  _id: 'student',
  studentId: '54-54001',
  fullName: 'Test student',
  major: MAJORS.CSEN,
  currentSemester: 9,
  gpa: 2.345,
  completedHours: 14,
}
const course = (id, semester = 1, extra = {}) => ({
  _id: id,
  code: `CSEN ${id}`,
  name: `Course ${id}`,
  creditHours: 4,
  courseType: COURSE_TYPES.CORE,
  curriculum: [{ major: MAJORS.CSEN, semester }],
  prerequisites: [],
  offeringSeasons: [SEASONS.WINTER],
  ...extra,
})
const record = (id, courseId, status, grade = null, extra = {}) => ({
  _id: id,
  course: courseId,
  status,
  grade,
  academicYear: '2025/2026',
  season: RECORD_SEASONS.WINTER,
  ...extra,
})

test('groups by recorded status, preserves failed retakes and exact grades, excludes other majors', () => {
  const courses = [
    course('101'),
    course('102', 2),
    course('103', 3, { prerequisites: ['101'] }),
    course('104', 4),
    course('201', 1, { curriculum: [{ major: MAJORS.DMET, semester: 1 }] }),
  ]
  const records = [
    record('a', '101', STATUS.FAILED, 5),
    record('b', '101', STATUS.PASSED, 1.15, { season: RECORD_SEASONS.FIRST_MAKEUP }),
    record('c', '102', STATUS.CURRENT),
    record('d', '103', STATUS.FAILED, 5),
    record('e', '104', STATUS.UNATTENDED),
  ]
  const result = buildAcademicHistory(student, records, courses)
  assert.deepEqual(
    result.completed.map((c) => c.id),
    ['101'],
  )
  assert.deepEqual(
    result.completed[0].attempts.map((a) => a.grade),
    [5, 1.15],
  )
  assert.deepEqual(
    result.current.map((c) => c.id),
    ['102'],
  )
  assert.deepEqual(
    result.remaining.filter((c) => c.kind === 'course').map((c) => c.id),
    ['103', '104'],
  )
  assert.equal(result.remaining[0].prerequisites[0].code, 'CSEN 101')
  assert.deepEqual(result.remaining[0].offeringSeasons, [SEASONS.WINTER])
  assert.equal(result.student.gpa, 2.345)
  assert.equal(result.student.completedHours, 14)
})

test('electives are four slots, with exactly two in each curriculum semester', () => {
  const electives = Array.from({ length: 10 }, (_, i) =>
    course(String(900 + i), null, { courseType: COURSE_TYPES.ELECTIVE }),
  )
  const result = buildAcademicHistory(student, [], electives)
  assert.deepEqual(
    result.remaining.map((c) => [c.semester, c.name, c.creditHours]),
    [
      [9, 'Elective I', 4],
      [9, 'Elective II', 4],
      [10, 'Elective I', 4],
      [10, 'Elective II', 4],
    ],
  )
  assert.equal(result.electiveOptions.length, 10)
  assert.equal(
    result.remaining.some((row) => row.code === 'CSEN 900'),
    false,
  )
})

test('distinct passed/current electives fill slots once; failed repeats fill none', () => {
  const courses = ['900', '901', '902'].map((id) =>
    course(id, null, { courseType: COURSE_TYPES.ELECTIVE }),
  )
  const records = [
    record('a', '900', STATUS.FAILED, 5),
    record('b', '900', STATUS.PASSED, 2),
    record('c', '900', STATUS.PASSED, 1.7),
    record('d', '901', STATUS.CURRENT),
    record('e', '902', STATUS.FAILED, 5),
  ]
  const result = buildAcademicHistory(student, records, courses)
  assert.deepEqual(
    result.remaining.map((c) => [c.semester, c.name]),
    [
      [10, 'Elective I'],
      [10, 'Elective II'],
    ],
  )
  assert.equal(result.completed[0].electiveSlot.name, 'Elective I')
  assert.equal(result.current[0].electiveSlot.name, 'Elective II')
  assert.equal(result.completed[0].attempts.length, 3)
  assert.equal(result.electiveOptions.length, 1)
  assert.equal(result.otherAttempts[0].id, '902')
})

test('excess electives are reported without inventing extra slots or hiding records', () => {
  const courses = ['900', '901', '902', '903', '904'].map((id) =>
    course(id, null, { courseType: COURSE_TYPES.ELECTIVE }),
  )
  const result = buildAcademicHistory(
    student,
    courses.map((c, i) => record(String(i), c._id, STATUS.PASSED, 2)),
    courses,
  )
  assert.equal(result.completed.length, 5)
  assert.equal(result.remaining.length, 0)
  assert.equal(
    result.issues.some((text) => text.includes('More than two electives')),
    true,
  )
  assert.equal(
    result.issues.some((text) => text.includes('More than four distinct')),
    true,
  )
})

test('missing values stay missing, while a genuine zero remains zero', () => {
  const result = buildAcademicHistory({ ...student, gpa: undefined, completedHours: 0 }, [], [])
  assert.equal(result.student.gpa, null)
  assert.equal(result.student.completedHours, 0)
  assert.equal(result.student.advisor, null)
  assert.equal(result.student.advisorStatus, 'unassigned')
})

test('undeclared majors do not receive every catalogue course or an invented study plan', () => {
  const result = buildAcademicHistory(
    { ...student, major: MAJORS.UNDECLARED },
    [record('a', '101', STATUS.PASSED, 2)],
    [course('101')],
  )
  assert.equal(result.curriculumAvailable, false)
  assert.equal(result.completed.length, 1)
  assert.equal(result.remaining.length, 0)
  assert.equal(result.issues.length, 1)
})

test('missing course and prerequisite records stay visible as data issues', () => {
  const result = buildAcademicHistory(
    { ...student, assignedAdvisor: 'missing' },
    [
      record('a', 'missing-course', STATUS.PASSED, 2),
      record('b', 'other-missing', STATUS.FAILED, 5),
    ],
    [course('101', 1, { prerequisites: ['missing-prerequisite'] })],
  )
  assert.equal(result.completed[0].name, 'Course unavailable')
  assert.equal(result.completed[0].attempts[0].grade, 2)
  assert.equal(result.remaining[0].prerequisites[0].name, 'Prerequisite unavailable')
  assert.equal(result.otherAttempts.length, 1)
  assert.equal(result.student.advisorStatus, 'unavailable')
  assert.equal(result.issues.length, 4)
})

test('an advisor summary never exposes unrelated fields', () => {
  const result = buildAcademicHistory(
    { ...student, passwordHash: 'private', email: 'private', assignedAdvisor: 'advisor' },
    [],
    [],
    { _id: 'advisor', fullName: 'Advisor', email: 'private', passwordHash: 'private' },
  )
  assert.deepEqual(result.student.advisor, { _id: 'advisor', fullName: 'Advisor' })
  assert.equal(JSON.stringify(result).includes('private'), false)
})
