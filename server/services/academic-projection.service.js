import mongoose from 'mongoose'
import {
  COURSE_RECORD_STATUS,
  GPA_SCALE,
  GRADE_SCALE,
  ROLES,
  SEASONS,
  STUDENT_ROLES,
} from '../constants/index.js'
import { AcademicRecord, Course, User } from '../models/index.js'
import AppError from '../utils/app-error.js'
import {
  ENGLISH_COURSE_CODES,
  getAllowance,
  getBachelorEligibility,
  getProbation,
} from './advising-details.service.js'

// Owner: Mohy (MS3 What-if; shared with MS3 Recovery). Projects a student's GPA,
// probation, next-semester allowance and bachelor eligibility under simulated grade and
// course changes. Probation, allowance and eligibility come from the existing req 59
// functions, called with the projected values; this file never repeats their rules.
// Nothing is saved: records are copied in memory and AcademicRecord is never written.

// ---- Assumptions (Mohy): one constant each ----

// W1: user.gpa is already weighted over user.completedHours, and those hours include
// failed courses' hours. A new grade adds its hours; a retake swaps points only.
export const USER_GPA_INCLUDES_FAILED_HOURS = true
// W2: a retake replaces one failed attempt (every failed grade on GRADE_SCALE is F).
export const RETAKE_REPLACES_ONE_FAILED_ATTEMPT = true
// W3: both "current" and "projected" are judged for the next semester (semester + 1),
// so the only difference between them is the simulated changes.
export const PROJECTION_SEMESTER_OFFSET = 1
// W4: projected GPA is rounded to this many decimals.
export const GPA_DECIMALS = 2
// W5: a student with no stored GPA starts from zero graded hours.
export const MISSING_GPA_STARTS_EMPTY = true
// W6: grades go on current (in-progress) or added courses; a course with an unresolved
// failure goes in `retakes`, never in `grades` or `add`.
export const GRADES_ONLY_ON_CURRENT_OR_ADDED = true
// W7: an added course must be in the student's major plan (or an English course) and
// not already passed, in progress or failed.
export const ADD_REQUIRES_STUDY_PLAN = true
// W8: a grade can be sent as its number (2.0) or its letter ("B").
export const ACCEPT_LETTER_GRADES = true
// W9: who may run a what-if: the student themself, their assigned Advisor, Coordinators.
export const WHAT_IF_ROLES = Object.freeze([...STUDENT_ROLES, ROLES.ADVISOR, ROLES.COORDINATOR])

export const PROBATION_VIEW = Object.freeze({
  ON: 'onProbation',
  OFF: 'notOnProbation',
  NOT_APPLICABLE: 'notApplicable',
  UNKNOWN: 'unknown',
})
const PROBATION_LABELS = Object.freeze({
  [PROBATION_VIEW.ON]: 'On probation',
  [PROBATION_VIEW.OFF]: 'Not on probation',
  [PROBATION_VIEW.NOT_APPLICABLE]: 'Not applicable',
  [PROBATION_VIEW.UNKNOWN]: 'Unknown',
})

export const MESSAGES = Object.freeze({
  INVALID_STUDENT: 'Invalid student ID',
  STUDENT_NOT_FOUND: 'Student not found',
  NOT_ALLOWED: 'Only the student, their assigned advisor or a coordinator can run a what-if',
  INVALID_BODY: 'Changes must be an object with grades, add, drop and retakes lists',
  INVALID_LIST: (field) => `${field} must be a list`,
  INVALID_COURSE: (field) => `${field}: invalid course ID`,
  INVALID_GRADE: (field) =>
    `${field}: grade must be one of ${GRADE_SCALE.map((g) => g.value.toFixed(1)).join(', ')}`,
  DUPLICATE_COURSE: (code) => `${code} appears more than once in the changes`,
  UNKNOWN_COURSE: 'A course in the changes does not exist',
  NOT_CURRENT: (code) => `${code} is not one of the student's current or added courses`,
  NEEDS_RETAKE: (code) => `${code} has a failed attempt, so use retakes`,
  NOT_FAILED: (code) => `${code} has no failed attempt to retake`,
  ALREADY_TAKEN: (code) => `${code} is already passed, in progress or failed`,
  NOT_IN_PLAN: (code) => `${code} is not in the student's study plan`,
})

const { CURRENT, FAILED, PASSED } = COURSE_RECORD_STATUS
const FAIL_GRADE = GRADE_SCALE.find((entry) => entry.letter === 'F').value
const idOf = (value) => String(value?._id ?? value)
const round = (value) => Number(value.toFixed(GPA_DECIMALS))

// ---- Pure functions (unit-tested without a database) ----

export function toGrade(value, field) {
  if (ACCEPT_LETTER_GRADES && typeof value === 'string') {
    const entry = GRADE_SCALE.find((g) => g.letter === value.trim().toUpperCase())
    if (entry) return entry.value
  }
  const entry =
    typeof value === 'number' && GRADE_SCALE.find((g) => Math.abs(g.value - value) < 1e-9)
  if (!entry) throw new AppError(400, MESSAGES.INVALID_GRADE(field))
  return entry.value
}

const listOf = (body, field) => {
  const value = body[field]
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) throw new AppError(400, MESSAGES.INVALID_LIST(field))
  return value
}

const courseIdOf = (value, field) => {
  if (!mongoose.isObjectIdOrHexString(value))
    throw new AppError(400, MESSAGES.INVALID_COURSE(field))
  return String(value)
}

// The request body → { grades: [{ course, grade }], add: [id], drop: [id], retakes: [...] }
// with course IDs as strings and grades as GRADE_SCALE values. Shape and grades only.
export function parseChanges(body) {
  const source = body ?? {}
  if (typeof source !== 'object' || Array.isArray(source)) {
    throw new AppError(400, MESSAGES.INVALID_BODY)
  }
  const graded = (field) =>
    listOf(source, field).map((entry) => {
      if (!entry || typeof entry !== 'object') throw new AppError(400, MESSAGES.INVALID_BODY)
      return { course: courseIdOf(entry.course, field), grade: toGrade(entry.grade, field) }
    })
  return {
    grades: graded('grades'),
    add: listOf(source, 'add').map((value) => courseIdOf(value, 'add')),
    drop: listOf(source, 'drop').map((value) => courseIdOf(value, 'drop')),
    retakes: graded('retakes'),
  }
}

export const changedCourseIds = (changes) => [
  ...changes.grades.map((entry) => entry.course),
  ...changes.add,
  ...changes.drop,
  ...changes.retakes.map((entry) => entry.course),
]

// Each course's statuses across the student's attempts.
function statusesByCourse(records) {
  const map = new Map()
  for (const record of records) {
    const id = idOf(record.course)
    if (!map.has(id)) map.set(id, new Set())
    map.get(id).add(record.status)
  }
  return map
}

export const inPlan = (course, major) =>
  ENGLISH_COURSE_CODES.includes(course.code) ||
  Boolean(course.curriculum?.some((placement) => placement.major === major))

// Throws 400 when a change doesn't fit the student's records. `courseById` maps every
// changed course ID to its catalogue entry.
export function validateChanges(changes, { records, courseById, major }) {
  // Each course appears at most once per list, and in one list only, except a course that
  // is added and then graded.
  const lists = {
    grades: changes.grades.map((entry) => entry.course),
    add: changes.add,
    drop: changes.drop,
    retakes: changes.retakes.map((entry) => entry.course),
  }
  const listsOf = new Map()
  for (const [name, list] of Object.entries(lists)) {
    for (const id of list) {
      if (!courseById.get(id)) throw new AppError(400, MESSAGES.UNKNOWN_COURSE)
      if (!listsOf.has(id)) listsOf.set(id, [])
      listsOf.get(id).push(name)
    }
  }
  for (const [id, names] of listsOf) {
    const addedThenGraded = names.length === 2 && names.includes('add') && names.includes('grades')
    if (names.length > 1 && !addedThenGraded) {
      throw new AppError(400, MESSAGES.DUPLICATE_COURSE(courseById.get(id).code))
    }
  }

  const statuses = statusesByCourse(records)
  const has = (id, status) => Boolean(statuses.get(id)?.has(status))
  const unresolvedFailure = (id) => has(id, FAILED) && !has(id, PASSED)
  const code = (id) => courseById.get(id).code

  for (const id of changes.add) {
    if (has(id, PASSED) || has(id, CURRENT) || has(id, FAILED)) {
      throw new AppError(400, MESSAGES.ALREADY_TAKEN(code(id)))
    }
    if (ADD_REQUIRES_STUDY_PLAN && !inPlan(courseById.get(id), major)) {
      throw new AppError(400, MESSAGES.NOT_IN_PLAN(code(id)))
    }
  }
  for (const { course: id } of changes.grades) {
    if (unresolvedFailure(id)) throw new AppError(400, MESSAGES.NEEDS_RETAKE(code(id)))
    if (!has(id, CURRENT) && !changes.add.includes(id)) {
      throw new AppError(400, MESSAGES.NOT_CURRENT(code(id)))
    }
  }
  for (const id of changes.drop) {
    if (!has(id, CURRENT)) throw new AppError(400, MESSAGES.NOT_CURRENT(code(id)))
  }
  for (const { course: id } of changes.retakes) {
    if (!unresolvedFailure(id)) throw new AppError(400, MESSAGES.NOT_FAILED(code(id)))
  }
}

// Weighted GPA after the changes (W1, W2, W5). Ungraded, added or dropped courses
// don't change the GPA.
// The hours the stored GPA is weighted by. A stored GPA with no completed hours (seed or
// imported data) is weighted by the hours of the graded records instead, so one simulated
// grade can't replace it.
function startingHours({ gpa, completedHours }, records, courseById) {
  if (gpa == null) return MISSING_GPA_STARTS_EMPTY ? 0 : (completedHours ?? 0)
  if (completedHours > 0) return completedHours
  return records.reduce(
    (sum, record) =>
      record.status === PASSED || record.status === FAILED
        ? sum + (courseById.get(idOf(record.course))?.creditHours ?? 0)
        : sum,
    0,
  )
}

const clampGpa = (value) => Math.min(GPA_SCALE.WORST, Math.max(GPA_SCALE.BEST, value))

// Weighted GPA after the changes (W1, W2, W5). Ungraded, added or dropped courses
// don't change the GPA.
export function projectGpa({ gpa, completedHours }, changes, { records, courseById }) {
  const startHours = startingHours({ gpa, completedHours }, records, courseById)
  let hours = startHours
  let points = gpa == null ? 0 : gpa * startHours
  for (const { course, grade } of changes.grades) {
    const creditHours = courseById.get(course).creditHours
    points += grade * creditHours
    hours += creditHours
  }
  for (const { course, grade } of changes.retakes) {
    const creditHours = courseById.get(course).creditHours
    if (startHours === 0) {
      // No weighted history to replace the failed grade in: count the retake as a new grade.
      points += grade * creditHours
      hours += creditHours
      continue
    }
    const failed = records.findLast(
      (record) => idOf(record.course) === course && record.status === FAILED,
    )
    const oldGrade = failed?.grade ?? FAIL_GRADE
    points += (grade - oldGrade) * creditHours
  }
  return {
    gpa: hours > 0 ? round(clampGpa(points / hours)) : gpa == null ? null : gpa,
    completedHours: hours,
  }
}

const gradedRecord = (course, grade) => ({
  course,
  status: grade < FAIL_GRADE ? PASSED : FAILED,
  grade,
})

// An in-memory copy of the records with the changes applied: a passing grade completes
// the course, F fails it, a retake replaces a failed attempt (and its in-progress
// attempt, if any), added courses are in progress, dropped courses are removed.
export function applyChangesToRecords(records, changes) {
  let copy = records.map((record) => ({
    course: idOf(record.course),
    status: record.status,
    grade: record.grade ?? null,
  }))
  const isCurrent = (id) => (record) => record.course === id && record.status === CURRENT

  const dropped = new Set(changes.drop)
  copy = copy.filter((record) => !(record.status === CURRENT && dropped.has(record.course)))
  for (const id of changes.add) copy.push({ course: id, status: CURRENT, grade: null })

  for (const { course, grade } of changes.grades) {
    copy = copy.filter((record) => !isCurrent(course)(record))
    copy.push(gradedRecord(course, grade))
  }
  for (const { course, grade } of changes.retakes) {
    copy = copy.filter((record) => !isCurrent(course)(record))
    const index = copy.findLastIndex((r) => r.course === course && r.status === FAILED)
    if (index >= 0) copy.splice(index, 1, gradedRecord(course, grade))
    else copy.push(gradedRecord(course, grade))
  }
  return copy
}

// getProbation returns false (not null) before probation applies, so "not applicable"
// is told apart by asking it about the worst GPA: if even that isn't probation, the
// rule doesn't apply in that semester.
export function probationView(semester, gpa) {
  const applies = getProbation(semester, GPA_SCALE.WORST).probation !== false
  const { probation, note } = getProbation(semester, gpa)
  let status = PROBATION_VIEW.UNKNOWN
  if (!applies) status = PROBATION_VIEW.NOT_APPLICABLE
  else if (probation === true) status = PROBATION_VIEW.ON
  else if (probation === false) status = PROBATION_VIEW.OFF
  return { status, label: PROBATION_LABELS[status], probation, note }
}

export function summarize({ semester, major, gpa, completedHours, records, courses }) {
  return {
    gpa,
    completedHours,
    probation: probationView(semester, gpa),
    nextTermAllowance: { semester, ...getAllowance(semester, gpa) },
    bachelorEligible: getBachelorEligibility({ major, records, courses }),
  }
}

// Pure core: `records` are the student's attempts, `courses` the eligibility catalogue
// plus every changed course.
export function projectFromData(student, changes, { records, courses }) {
  const courseById = new Map(courses.map((course) => [idOf(course._id), course]))
  validateChanges(changes, { records, courseById, major: student.major })
  const semester = (student.currentSemester ?? 0) + PROJECTION_SEMESTER_OFFSET
  const base = { semester, major: student.major, courses }
  const current = summarize({
    ...base,
    gpa: student.gpa ?? null,
    completedHours: student.completedHours ?? 0,
    records,
  })
  const projectedGpa = projectGpa(student, changes, { records, courseById })
  const projected = summarize({
    ...base,
    ...projectedGpa,
    records: applyChangesToRecords(records, changes),
  })
  return { semester, current, projected }
}

// ---- Database access ----

export function accessBlockReason(user, student) {
  if (user.role === ROLES.COORDINATOR) return null
  if (STUDENT_ROLES.includes(user.role)) {
    return idOf(user._id) === idOf(student._id) ? null : MESSAGES.NOT_ALLOWED
  }
  if (user.role === ROLES.ADVISOR && student.assignedAdvisor) {
    return idOf(student.assignedAdvisor) === idOf(user._id) ? null : MESSAGES.NOT_ALLOWED
  }
  return MESSAGES.NOT_ALLOWED
}

export async function findStudent(id) {
  if (!mongoose.isObjectIdOrHexString(id)) throw new AppError(400, MESSAGES.INVALID_STUDENT)
  const student = await User.findById(id)
    .select(
      'fullName studentId role major currentSemester gpa completedHours assignedAdvisor advisingReasons',
    )
    .lean()
  if (!student || !STUDENT_ROLES.includes(student.role)) {
    throw new AppError(404, MESSAGES.STUDENT_NOT_FOUND)
  }
  return student
}

// `changes` are already parsed (parseChanges). Loads the records and catalogue.
export async function projectStudent(student, changes) {
  const records = await AcademicRecord.find({ student: student._id })
    .select('course status grade')
    .lean()
  const courses = await Course.find({
    $or: [
      { 'curriculum.major': student.major },
      { code: { $in: ENGLISH_COURSE_CODES } },
      { _id: { $in: [...changedCourseIds(changes), ...records.map((record) => record.course)] } },
    ],
  })
    .select('code name creditHours curriculum')
    .lean()
  return projectFromData(student, changes, { records, courses })
}

// POST /api/students/:id/what-if. Order: student ID (400), student (404), access (403),
// changes (400). Read-only.
export async function runWhatIf({ user, studentId, body }) {
  const student = await findStudent(studentId)
  const reason = accessBlockReason(user, student)
  if (reason) throw new AppError(403, reason)
  const changes = parseChanges(body)
  const projection = await projectStudent(student, changes)
  return {
    student: {
      _id: student._id,
      fullName: student.fullName,
      studentId: student.studentId,
      major: student.major ?? null,
      currentSemester: student.currentSemester ?? null,
    },
    ...projection,
  }
}

// ---- What-if options (MS3 What-if step 2) ----

// W10: courses offered for "add" are in the student's plan (or English), never attempted
// (unattended-only is fine), up to this many semesters ahead of the current one.
// Electives (no fixed semester) are left out of the list.
export const ADDABLE_MAX_SEMESTERS_AHEAD = 1

const optionOf = (course, major) => ({
  _id: idOf(course._id),
  code: course.code,
  name: course.name ?? null,
  creditHours: course.creditHours,
  semester: course.curriculum?.find((placement) => placement.major === major)?.semester ?? null,
})
const byCode = (a, b) => a.code.localeCompare(b.code)

// What the planner can change: current courses (grade or drop), unresolved failures
// (retake) and courses that can be added. Same rules as validateChanges.
// A course is taught in the season of its study-plan semester: odd semesters in
// winter, even ones in spring. A summer term, or a course with no fixed semester
// (an elective), isn't limited.
export function seasonOfSemester(semester) {
  if (!Number.isInteger(semester)) return null
  return semester % 2 === 1 ? SEASONS.WINTER : SEASONS.SPRING
}
export function taughtInSeason(course, major, season) {
  if (season !== SEASONS.WINTER && season !== SEASONS.SPRING) return true
  const semester = course.curriculum?.find((placement) => placement.major === major)?.semester
  const taught = seasonOfSemester(semester)
  return taught === null || taught === season
}

export function buildWhatIfOptions(student, { records, courses }) {
  const statuses = statusesByCourse(records)
  const has = (id, status) => Boolean(statuses.get(id)?.has(status))
  const codeOf = new Map(courses.map((course) => [idOf(course._id), course.code]))
  // Required courses the student hasn't passed yet (codes), for a course they could add.
  const missingPrerequisites = (course) =>
    (course.prerequisites ?? [])
      .map(idOf)
      .filter((id) => !has(id, PASSED))
      .map((id) => codeOf.get(id) ?? 'a required course')
  const maxSemester = (student.currentSemester ?? 0) + ADDABLE_MAX_SEMESTERS_AHEAD
  const current = []
  const retakes = []
  const addable = []
  for (const course of courses) {
    const id = idOf(course._id)
    const option = optionOf(course, student.major)
    if (has(id, FAILED) && !has(id, PASSED)) {
      const failed = records.findLast((r) => idOf(r.course) === id && r.status === FAILED)
      retakes.push({
        ...option,
        failedGrade: failed?.grade ?? FAIL_GRADE,
        inProgress: has(id, CURRENT),
      })
    } else if (has(id, CURRENT)) {
      current.push(option)
    } else if (
      !has(id, PASSED) &&
      inPlan(course, student.major) &&
      option.semester != null &&
      option.semester <= maxSemester
    ) {
      addable.push({ ...option, missingPrerequisites: missingPrerequisites(course) })
    }
  }
  return {
    current: current.sort(byCode),
    retakes: retakes.sort(byCode),
    addable: addable.sort((a, b) => a.semester - b.semester || byCode(a, b)),
  }
}

// The student's attempts and every course the planner can touch: the major's plan,
// the English courses and anything the student has a record in.
export async function loadProjectionData(student) {
  const records = await AcademicRecord.find({ student: student._id })
    .select('course status grade')
    .lean()
  const courses = await Course.find({
    $or: [
      { 'curriculum.major': student.major },
      { code: { $in: ENGLISH_COURSE_CODES } },
      { _id: { $in: records.map((record) => record.course) } },
    ],
  })
    .select('code name creditHours curriculum prerequisites')
    .lean()
  return { records, courses }
}

// GET /api/students/:id/what-if/options. Same access as the POST.
export async function getWhatIfOptions({ user, studentId }) {
  const student = await findStudent(studentId)
  const reason = accessBlockReason(user, student)
  if (reason) throw new AppError(403, reason)
  const { records, courses } = await loadProjectionData(student)
  return {
    student: {
      _id: student._id,
      gpa: student.gpa ?? null,
      completedHours: student.completedHours ?? 0,
      currentSemester: student.currentSemester ?? null,
    },
    ...buildWhatIfOptions(student, { records, courses }),
  }
}
