import mongoose from 'mongoose'
import {
  AcademicRecord,
  Course,
  CourseOffering,
  ExitExamRequest,
  ExtraHoursRequest,
  Term,
  User,
} from '../models/index.js'
import {
  COURSE_RECORD_STATUS,
  COURSE_TYPES,
  EXTRA_HOURS_DECISION,
  SETTLEMENT_STATUS,
  MAX_TOTAL_CREDIT_HOURS,
  REQUEST_DECISION as EXIT_EXAM_STATUS,
  MAJORS,
  PUBLICATION_STATUS,
  ROLES,
  SEASONS,
  getCreditAllowance,
} from '../constants/index.js'
import { getAcademicHistory } from './academic-history.service.js'
import AppError from '../utils/app-error.js'

export const idOf = (value) => String(value?._id ?? value)
export function validId(value, field = 'id') {
  if (typeof value !== 'string' || !mongoose.isObjectIdOrHexString(value)) {
    throw new AppError(400, `Invalid ${field}`)
  }
  return value
}
export function text(value, field, max, required = true) {
  if (typeof value !== 'string' || (required && !value.trim()) || value.trim().length > max) {
    throw new AppError(
      400,
      `${field} ${required ? 'is required and ' : ''}must be at most ${max} characters`,
    )
  }
  return value.trim()
}
export async function getStudent(studentId, user, requireAssignment = false) {
  validId(studentId, 'student')
  const student = await User.findOne({ _id: studentId, role: ROLES.ADVISING_STUDENT })
  if (!student) throw new AppError(404, 'Advising student not found')
  if (requireAssignment && idOf(student.assignedAdvisor) !== idOf(user)) {
    throw new AppError(403, 'This student is not assigned to you')
  }
  return student
}

// The planning horizon begins with the current (unfinished) term, or the next
// future term. It contains one of each season and ends within one calendar year.
export async function nextTerms(now = new Date()) {
  const candidates = await Term.find({ termEnd: { $gte: now } }).sort({ termStart: 1 })
  const terms = []
  for (const term of candidates) {
    if (!terms.some((t) => t.season === term.season)) terms.push(term)
    if (terms.length === 3) break
  }
  checkHorizon(terms)
  return terms
}
export function checkHorizon(terms) {
  if (
    terms.length !== 3 ||
    new Set(terms.map((t) => t.season)).size !== 3 ||
    terms.some((t) => !Object.values(SEASONS).includes(t.season))
  ) {
    throw new AppError(409, 'Set up the next Winter, Spring and Summer terms before planning')
  }
  const end = new Date(terms[0].termStart)
  end.setUTCFullYear(end.getUTCFullYear() + 1)
  if (
    terms[2].termEnd > end ||
    terms.some((t, i) => i > 0 && t.termStart <= terms[i - 1].termEnd)
  ) {
    throw new AppError(
      409,
      'Planning terms must be chronological, non-overlapping and finish within one year',
    )
  }
}

export async function planningContext(student, termIds) {
  if (student.major === MAJORS.UNDECLARED)
    throw new AppError(409, 'Declare the student’s major before creating a graduation plan')
  const currentTerms = await nextTerms()
  const terms = termIds
    ? await Term.find({ _id: { $in: termIds } }).sort({ termStart: 1 })
    : currentTerms
  // A saved horizon must still be the next three terms at submission/acceptance.
  checkHorizon(terms)
  const records = await AcademicRecord.find({ student: student._id }).populate('course')
  const passed = new Set(
    records.filter((r) => r.status === COURSE_RECORD_STATUS.PASSED).map((r) => idOf(r.course)),
  )
  const history = await getAcademicHistory(student)
  if (
    !history.curriculumAvailable ||
    history.issues.some((issue) => /missing|unavailable/.test(issue))
  )
    throw new AppError(409, 'Resolve missing academic-history data before planning')
  const fixedIds = history.remaining.filter((row) => row.kind === 'course').map((row) => row.id)
  const electiveSlots = history.remaining.filter((row) => row.kind === 'electiveSlot')
  const candidateIds = [
    ...fixedIds,
    ...(electiveSlots.length ? history.electiveOptions.map((row) => row.id) : []),
  ]
  const remaining = await Course.find({ _id: { $in: candidateIds } })
  const currentByTerm = Object.fromEntries(
    terms.map((t) => [
      idOf(t),
      history.current.filter((row) =>
        row.attempts.some(
          (a) =>
            a.status === COURSE_RECORD_STATUS.CURRENT &&
            a.academicYear === t.academicYear &&
            a.season === t.season,
        ),
      ),
    ]),
  )
  const currentOrder = Object.fromEntries(
    terms.flatMap((t, index) => currentByTerm[idOf(t)].map((row) => [row.id, index])),
  )
  const fixedRemaining = fixedIds
  const failedIds = new Set(
    records
      .filter(
        (r) =>
          r.status === COURSE_RECORD_STATUS.FAILED &&
          !passed.has(idOf(r.course)) &&
          candidateIds.includes(idOf(r.course)),
      )
      .map((r) => idOf(r.course)),
  )
  const offerings = await CourseOffering.find({
    term: { $in: terms.map((t) => t._id) },
    publicationStatus: PUBLICATION_STATUS.PUBLISHED,
  })
  const approvals = await ExtraHoursRequest.find({
    decision: EXTRA_HOURS_DECISION.APPROVED,
    settlementStatus: {
      $in: [SETTLEMENT_STATUS.PAID, SETTLEMENT_STATUS.DEFERRED_TO_NEXT_INSTALLMENT],
    },
    student: student._id,
    term: { $in: terms.map((t) => t._id) },
  })
  const standardLimit = getCreditAllowance(student.currentSemester, student.academicStanding)
  if (standardLimit == null)
    throw new AppError(
      409,
      'No standard credit-hour allowance is defined for this student’s semester',
    )
  // Dedupe authorized course hours across settled requests; an approval alone
  // does not activate hours, and cancelled/refunded requests never count.
  const extraHours = {}
  for (const approval of approvals) {
    const key = idOf(approval.term)
    extraHours[key] ??= {}
    for (const item of approval.items)
      extraHours[key][idOf(item.course)] = Math.max(
        extraHours[key][idOf(item.course)] ?? 0,
        item.creditHours,
      )
  }
  const limits = Object.fromEntries(
    terms.map((t) => [
      idOf(t),
      Math.min(
        MAX_TOTAL_CREDIT_HOURS,
        standardLimit + Object.values(extraHours[idOf(t)] ?? {}).reduce((a, b) => a + b, 0),
      ),
    ]),
  )
  const approvedExams = await ExitExamRequest.find({
    student: student._id,
    status: EXIT_EXAM_STATUS.APPROVED,
  }).populate('course')
  return {
    student,
    terms,
    currentTerms,
    remaining,
    fixedRemaining,
    electiveSlots,
    extraHours,
    currentCourses: history.current,
    currentByTerm,
    currentOrder,
    failedIds: [...failedIds],
    passed: [...passed],
    offerings,
    limits,
    standardLimit,
    approvedExams,
  }
}

export function parseAssignments(input) {
  if (!Array.isArray(input) || input.length > 300)
    throw new AppError(400, 'Assignments must be an array of up to 300 courses')
  return input.map((a) => ({
    course: validId(a?.course, 'course'),
    term: validId(a?.term, 'term'),
  }))
}

export function validateAssignments(context, assignments) {
  const remaining = new Map(context.remaining.map((c) => [idOf(c), c]))
  const termOrder = new Map(context.terms.map((t, i) => [idOf(t), i]))
  const assigned = new Map()
  const totals = Object.fromEntries(
    context.terms.map((t) => [
      idOf(t),
      context.currentByTerm[idOf(t)].reduce((sum, row) => sum + row.creditHours, 0),
    ]),
  )
  const errors = []
  for (const a of assignments) {
    const courseId = idOf(a.course),
      termId = idOf(a.term)
    const course = remaining.get(courseId),
      index = termOrder.get(termId)
    if (!course || index == null) {
      errors.push({ message: 'Assign only remaining courses to the three planning terms' })
      continue
    }
    if (assigned.has(courseId))
      errors.push({ message: `${course.code} is assigned more than once` })
    assigned.set(courseId, index)
    if (
      course.courseType === COURSE_TYPES.ELECTIVE &&
      course.creditHours < (context.electiveSlots[0]?.creditHours ?? 4)
    )
      errors.push({
        message: `${course.code} does not provide enough credit hours for an elective slot`,
      })
    const term = context.terms[index]
    if (
      !course.offeringSeasons.includes(term.season) ||
      !context.offerings.some((o) => idOf(o.course) === courseId && idOf(o.term) === termId)
    ) {
      errors.push({
        message: `${course.code} needs a published offering in ${term.season} ${term.academicYear}`,
      })
    }
    totals[termId] += course.creditHours
  }
  for (const a of assignments) {
    const course = remaining.get(idOf(a.course)),
      index = termOrder.get(idOf(a.term))
    if (!course || index == null) continue
    for (const prerequisite of course.prerequisites) {
      const key = idOf(prerequisite)
      if (
        !context.passed.includes(key) &&
        !(assigned.has(key) && assigned.get(key) < index) &&
        !(context.currentOrder[key] != null && context.currentOrder[key] < index)
      ) {
        errors.push({
          message: `${course.code}: each prerequisite must already be passed or planned in an earlier term`,
        })
      }
    }
  }
  for (const term of context.terms) {
    const placed = assignments
      .filter((a) => idOf(a.term) === idOf(term))
      .map((a) => idOf(a.course))
      .concat(context.currentByTerm[idOf(term)].map((row) => row.id))
    const extra = placed.reduce(
      (sum, key) =>
        sum +
        Math.min(
          context.extraHours[idOf(term)]?.[key] ?? 0,
          remaining.get(key)?.creditHours ??
            context.currentByTerm[idOf(term)].find((row) => row.id === key)?.creditHours ??
            0,
        ),
      0,
    )
    const limit = Math.min(MAX_TOTAL_CREDIT_HOURS, context.standardLimit + extra)
    if (totals[idOf(term)] > limit)
      errors.push({
        message: `${term.season} ${term.academicYear}: ${totals[idOf(term)]} credit hours exceeds the approved limit of ${limit}`,
      })
  }
  for (const term of context.terms) {
    const electives = assignments.filter(
      (a) =>
        idOf(a.term) === idOf(term) &&
        remaining.get(idOf(a.course))?.courseType === COURSE_TYPES.ELECTIVE,
    )
    if (
      electives.length +
        context.currentByTerm[idOf(term)].filter((row) => row.courseType === COURSE_TYPES.ELECTIVE)
          .length >
      2
    )
      errors.push({ message: 'At most two electives may be placed in one term' })
  }
  return { errors, totals, assigned }
}

export async function validateFinalPlan(plan) {
  const student = await getStudent(idOf(plan.student))
  const context = await planningContext(student, plan.terms)
  if (context.terms.some((t, i) => idOf(t) !== idOf(context.currentTerms[i])))
    throw new AppError(
      409,
      'The planning horizon changed. Update the draft to the next three terms',
    )
  const { errors, assigned } = validateAssignments(context, planAssignments(plan, context.terms))
  const unassigned = context.remaining.filter(
    (c) => context.fixedRemaining.includes(idOf(c)) && !assigned.has(idOf(c)),
  )
  const chosenElectives = context.remaining.filter(
    (c) => c.courseType === COURSE_TYPES.ELECTIVE && assigned.has(idOf(c)),
  )
  const examElective = context.approvedExams.find(
    (e) => idOf(e) === idOf(plan.exitExamRequest) && e.course?.courseType === COURSE_TYPES.ELECTIVE,
  )
  const electiveCount = chosenElectives.length + (examElective ? 1 : 0)
  if (electiveCount !== context.electiveSlots.length)
    errors.push({
      message: `Choose exactly ${context.electiveSlots.length} remaining elective courses (including any approved elective exit exam)`,
    })
  if (examElective) unassigned.push(examElective.course)
  let exam
  if (plan.exitExamRequest) {
    exam = context.approvedExams.find((e) => idOf(e) === idOf(plan.exitExamRequest))
    if (
      !exam ||
      unassigned.length !== 1 ||
      idOf(exam.course) !== idOf(unassigned[0]) ||
      context.failedIds.length !== 1 ||
      context.failedIds[0] !== idOf(exam.course) ||
      exam.terms.map(idOf).sort().join() !== context.terms.map(idOf).sort().join()
    ) {
      errors.push({
        message:
          'The exit exam must be approved for the sole unassigned failed course and these planning terms',
      })
    } else if (canPlaceCourse(context, idOf(exam.course), planAssignments(plan, context.terms))) {
      errors.push({ message: 'The exit-exam course can now be repeated in a valid planning term' })
    }
  } else if (unassigned.length)
    errors.push({
      message: `Assign every remaining course: ${unassigned.map((c) => c.code).join(', ')}`,
    })
  if (!context.remaining.length)
    errors.push({ message: 'This student has no remaining courses to plan' })
  if (errors.length) throw new AppError(400, 'The graduation plan is not ready', errors)
  return context
}

// A failed course cannot be replaced simply because the Advisor prefers an exam.
// With a draft, try each placement against that draft's loads and prerequisites.
// Without a draft, fail closed when any published offering is available.
export function canPlaceCourse(context, courseId, assignments) {
  const course = context.remaining.find((c) => idOf(c) === courseId)
  if (!course) return false
  return context.terms.some((term) => {
    if (
      !course.offeringSeasons.includes(term.season) ||
      !context.offerings.some((o) => idOf(o.course) === courseId && idOf(o.term) === idOf(term))
    )
      return false
    const candidate = [
      ...assignments.filter((a) => idOf(a.course) !== courseId),
      { course: courseId, term: idOf(term) },
    ]
    return validateAssignments(context, candidate).errors.length === 0
  })
}

export function planAssignments(plan, terms) {
  return (plan.placements ?? []).map((p) => ({
    course: idOf(p.course),
    term: idOf(terms.find((t) => t.academicYear === p.academicYear && t.season === p.season)),
  }))
}
export function toPlacements(assignments, terms) {
  return assignments.map((a) => {
    const term = terms.find((t) => idOf(t) === idOf(a.term))
    return { course: a.course, academicYear: term.academicYear, season: term.season }
  })
}
