import {
  ACADEMIC_STANDING,
  COURSE_RECORD_STATUS,
  getCreditAllowance,
  MAJORS,
  PROBATION_GPA_THRESHOLD,
} from '../constants/index.js'

// Owner: Mohy (req 59). The academic rules behind a student's advising details, as
// pure functions with no database access.
//
// The sheet's rules are in the req 59 row. These decisions go beyond it, and all of
// them live here:
// - Semesters 1-2 have no allowance and are never on probation, whatever the GPA.
// - Semester 3+ with no GPA: probation is unknown, so the standard allowance is shown
//   with a note instead of guessing.
// - Advising reasons are shown as stored, even if they disagree with the GPA.
// - Semester 1-6 courses come from the student's own major.
// - A passed attempt resolves a course. A failed course with no pass counts as one
//   unresolved failure, even while it is being retaken or has an unattended attempt.
// - A semester 1-6 course that was never failed and never passed blocks eligibility
//   (never taken, unattended or in progress).
// - An undeclared major has no study plan, so eligibility cannot be determined.
// - Transfer students are judged only on the records in the system.

const { FAILED, PASSED } = COURSE_RECORD_STATUS

const FIRST_SEMESTER_WITH_PROBATION = 3
const LAST_BACHELOR_REQUIRED_SEMESTER = 6
const MAX_FAILED_COURSES_FOR_BACHELOR = 2
const MAJORS_WITH_STUDY_PLAN = [MAJORS.CSEN, MAJORS.DMET]

// The "English courses" section of the curriculum sheet (rows 119-122).
export const ENGLISH_COURSE_CODES = Object.freeze(['AS 102', 'SM 101', 'CPS 402', 'RPW 401'])

export const BACHELOR_ELIGIBILITY = Object.freeze({
  ELIGIBLE: 'eligible',
  NOT_ELIGIBLE: 'notEligible',
  CANNOT_BE_DETERMINED: 'cannotBeDetermined',
})

export function getProbation(semester, gpa) {
  if (semester < FIRST_SEMESTER_WITH_PROBATION) return { probation: false, note: null }
  if (gpa == null) return { probation: null, note: 'GPA missing, cannot determine probation' }
  return { probation: gpa >= PROBATION_GPA_THRESHOLD, note: null }
}

export function getAllowance(semester, gpa) {
  const standardAllowance = getCreditAllowance(semester, ACADEMIC_STANDING.GOOD)
  if (standardAllowance === null) {
    return {
      allowance: null,
      standardAllowance: null,
      reduced: false,
      increaseBlocked: false,
      note: 'Not defined for this semester',
    }
  }

  const { probation } = getProbation(semester, gpa)
  if (probation) {
    return {
      allowance: getCreditAllowance(semester, ACADEMIC_STANDING.PROBATION),
      standardAllowance,
      reduced: true,
      increaseBlocked: true,
      note: null,
    }
  }
  return {
    allowance: standardAllowance,
    standardAllowance,
    reduced: false,
    increaseBlocked: false,
    note: probation === null ? 'May be reduced if the student is on probation' : null,
  }
}

export function getAdvisingReasons(student) {
  return [...(student.advisingReasons ?? [])]
}

const semesterIn = (course, major) =>
  course.curriculum?.find((placement) => placement.major === major)?.semester ?? null

const isRequiredForBachelor = (course, major) => {
  const semester = semesterIn(course, major)
  return semester != null && semester <= LAST_BACHELOR_REQUIRED_SEMESTER
}

const courseSummary = (course, major) => ({
  code: course.code,
  name: course.name ?? null,
  semester: semesterIn(course, major),
})

// `records` are one student's attempts (AcademicRecord) with `course` as an ID or a
// populated course. `courses` is the catalogue, each with `code` and `curriculum`.
export function getBachelorEligibility({ major, records = [], courses = [] }) {
  if (!MAJORS_WITH_STUDY_PLAN.includes(major)) {
    return {
      status: BACHELOR_ELIGIBILITY.CANNOT_BE_DETERMINED,
      reasons: ['Cannot be determined without a declared CSEN or DMET major'],
      failedCount: null,
      maxFailedCourses: MAX_FAILED_COURSES_FOR_BACHELOR,
      failedCourses: [],
      englishNotPassed: [],
      incompleteCourses: [],
    }
  }

  const attempts = new Map()
  for (const record of records) {
    const courseId = String(record.course?._id ?? record.course)
    if (!attempts.has(courseId)) attempts.set(courseId, new Set())
    attempts.get(courseId).add(record.status)
  }
  const statusesOf = (course) => attempts.get(String(course._id)) ?? new Set()

  // Checked by code against passes, so a course missing from the catalogue can't
  // make a student eligible.
  const passedCodes = new Set(
    courses.filter((course) => statusesOf(course).has(PASSED)).map((course) => course.code),
  )
  // Keeps the list's own order, which the UI summary uses. A code missing from the
  // catalogue still appears, with no name or semester.
  const englishNotPassed = ENGLISH_COURSE_CODES.filter((code) => !passedCodes.has(code)).map(
    (code) => {
      const course = courses.find((entry) => entry.code === code)
      return course ? courseSummary(course, major) : { code, name: null, semester: null }
    },
  )

  const failedCourses = []
  const incompleteCourses = []
  const required = courses
    .filter(
      (course) =>
        !ENGLISH_COURSE_CODES.includes(course.code) && isRequiredForBachelor(course, major),
    )
    .sort((a, b) => semesterIn(a, major) - semesterIn(b, major) || a.code.localeCompare(b.code))
  for (const course of required) {
    const statuses = statusesOf(course)
    if (statuses.has(PASSED)) continue
    if (statuses.has(FAILED)) failedCourses.push(courseSummary(course, major))
    else incompleteCourses.push(courseSummary(course, major))
  }

  const reasons = [
    ...englishNotPassed.map(({ code }) => `English course not completed: ${code}`),
    ...incompleteCourses.map(({ code }) => `Semester 1–6 course not completed: ${code}`),
  ]
  if (failedCourses.length > MAX_FAILED_COURSES_FOR_BACHELOR) {
    reasons.push(
      `${failedCourses.length} unresolved failed semester 1–6 courses (at most ${MAX_FAILED_COURSES_FOR_BACHELOR} allowed)`,
    )
  }

  return {
    status: reasons.length ? BACHELOR_ELIGIBILITY.NOT_ELIGIBLE : BACHELOR_ELIGIBILITY.ELIGIBLE,
    reasons,
    failedCount: failedCourses.length,
    maxFailedCourses: MAX_FAILED_COURSES_FOR_BACHELOR,
    failedCourses,
    englishNotPassed,
    incompleteCourses,
  }
}
