import mongoose from 'mongoose'
import {
  ACADEMIC_STANDING,
  ACCOUNT_STATUS,
  COURSE_RECORD_STATUS,
  EXTRA_HOURS_DECISION,
  MAX_TOTAL_CREDIT_HOURS,
  ROLES,
  REFERENCE_PREFIXES,
  SETTLEMENT_STATUS,
  getCreditAllowance,
} from '../constants/index.js'
import {
  AcademicRecord,
  Course,
  ExtraHoursRequest,
  StudentSchedule,
  Term,
  User,
} from '../models/index.js'
import { notify } from './notification.service.js'
import { NOTIFICATION_TYPES } from '../constants/index.js'
import AppError from '../utils/app-error.js'
import { nextReference } from '../utils/next-reference.js'

const COURSE_FIELDS = 'code name creditHours'
const TERM_FIELDS = 'academicYear season termStart termEnd'

export function assertRequestId(id) {
  if (!mongoose.isObjectIdOrHexString(id)) throw new AppError(400, 'Invalid request ID')
}

function populate(query) {
  return query
    .populate(
      'student',
      'fullName email studentId currentSemester academicStanding assignedAdvisor',
    )
    .populate('requestedBy', 'fullName email role')
    .populate('decidedBy', 'fullName email role')
    .populate('term', TERM_FIELDS)
    .populate('items.course', COURSE_FIELDS)
    .populate('history.by', 'fullName email role')
}

function view(request) {
  return {
    ...request,
    student: request.student,
    items: (request.items ?? []).map((item) => ({
      course: item.course,
      creditHours: item.creditHours,
      isRepeat: item.isRepeat,
      pricePerHour: item.pricePerHour,
      subtotal: item.subtotal,
    })),
    totalHours: request.totalHours,
    totalAmount: request.totalAmount,
    canWithdraw: request.decision === EXTRA_HOURS_DECISION.PENDING,
    canDecide: request.decision === EXTRA_HOURS_DECISION.PENDING,
  }
}

function eligibility(student, hoursBefore, hours) {
  const standardAllowance = getCreditAllowance(student.currentSemester, student.academicStanding)
  return {
    standardAllowance,
    hoursBefore,
    hoursAfter: hoursBefore + hours,
    graduatingWithinYear: student.currentSemester >= 9,
    probation: student.academicStanding === ACADEMIC_STANDING.PROBATION,
  }
}

async function findStudentForAdvisor(advisor, studentId) {
  const student = await User.findOne({ _id: studentId, role: ROLES.ADVISING_STUDENT })
  if (!student) throw new AppError(404, 'Advising student not found')
  if (!student.assignedAdvisor?.equals(advisor._id)) {
    throw new AppError(403, 'You can only request extra hours for your assigned students')
  }
  return student
}

export async function listRequests(user, filters = {}) {
  const filter = {}
  if (user.role === ROLES.ADVISOR) filter.requestedBy = user._id
  if (filters.decision && Object.values(EXTRA_HOURS_DECISION).includes(filters.decision)) {
    filter.decision = filters.decision
  }
  if (filters.requestedBy && user.role === ROLES.COORDINATOR)
    filter.requestedBy = filters.requestedBy
  if (filters.settlementOption) filter.settlementOption = filters.settlementOption
  if (filters.settlementStatus) filter.settlementStatus = filters.settlementStatus
  const requests = await populate(
    ExtraHoursRequest.find(filter).sort({ createdAt: -1, _id: -1 }),
  ).lean()
  return requests.map(view)
}

// With `studentId`, the courses leave out what that student already passed (req 83).
export async function getRequestOptions(advisor, studentId) {
  const [students, allCourses, term] = await Promise.all([
    User.find({ role: ROLES.ADVISING_STUDENT, assignedAdvisor: advisor._id })
      .select('fullName studentId currentSemester academicStanding')
      .sort({ fullName: 1 })
      .lean(),
    Course.find().select('code name creditHours').sort({ code: 1 }).lean(),
    Term.findCurrent(),
  ])
  let courses = allCourses
  if (studentId) {
    if (!mongoose.isObjectIdOrHexString(studentId))
      throw new AppError(400, 'Choose a valid student')
    const student = await findStudentForAdvisor(advisor, studentId)
    const passed = new Set(
      (
        await AcademicRecord.find({ student: student._id, status: COURSE_RECORD_STATUS.PASSED })
          .select('course')
          .lean()
      ).map((record) => String(record.course)),
    )
    courses = allCourses.filter((course) => !passed.has(String(course._id)))
  }
  return {
    students,
    courses,
    term: term ? { _id: term._id, academicYear: term.academicYear, season: term.season } : null,
  }
}

export async function getRequest(user, id) {
  assertRequestId(id)
  const filter = { _id: id }
  if (user.role === ROLES.ADVISOR) filter.requestedBy = user._id
  const request = await populate(ExtraHoursRequest.findOne(filter)).lean()
  if (!request) throw new AppError(404, 'Extra-hours request not found')
  return view(request)
}

function assertCreditLimits(student, requestedHours, statusCode) {
  const standardAllowance = getCreditAllowance(student.currentSemester, student.academicStanding)
  if (standardAllowance == null)
    throw new AppError(statusCode, 'This student has no standard credit-hour allowance')
  if (standardAllowance + requestedHours > MAX_TOTAL_CREDIT_HOURS) {
    throw new AppError(
      statusCode,
      `Standard allowance plus requested hours cannot exceed ${MAX_TOTAL_CREDIT_HOURS}`,
    )
  }
  if (student.currentSemester < 9 && requestedHours > 3) {
    throw new AppError(
      statusCode,
      'Students not graduating within a year may request at most 3 hours above their standard allowance',
    )
  }
}

export async function createRequest(advisor, body) {
  const { studentId, termId, items, withBachelorProject = false } = body ?? {}
  if (!studentId || !Array.isArray(items) || items.length === 0) {
    throw new AppError(400, 'Student and at least one course are required')
  }
  const student = await findStudentForAdvisor(advisor, studentId)
  if (student.academicStanding === ACADEMIC_STANDING.PROBATION) {
    throw new AppError(400, 'Students on probation cannot request extra hours')
  }
  const term = termId ? await Term.findById(termId) : await Term.findCurrent()
  if (!term) throw new AppError(400, 'No academic term is available')
  const schedule = await StudentSchedule.findOne({ student: student._id, term: term._id })
    .populate('entries.course', 'creditHours')
    .lean()
  const hoursBefore = (schedule?.entries ?? []).reduce(
    (total, entry) => total + (entry.course?.creditHours ?? 0),
    0,
  )
  const courseIds = items.map((item) => item.courseId)
  if (courseIds.some((id) => !mongoose.isObjectIdOrHexString(id))) {
    throw new AppError(400, 'Each course must have a valid ID')
  }
  const courses = await Course.find({ _id: { $in: courseIds } }).select('code creditHours')
  if (new Set(courseIds.map(String)).size !== courseIds.length) {
    throw new AppError(400, 'A course can only be included once per request')
  }
  const byId = new Map(courses.map((course) => [String(course._id), course]))
  const previousAttempts = await AcademicRecord.find({
    student: student._id,
    course: { $in: courseIds },
  })
    .select('course status')
    .lean()
  const attempted = new Set(previousAttempts.map((record) => String(record.course)))
  // Req 83: extra hours are for courses still to be taken; a passed course can't be requested.
  const passed = previousAttempts.find((record) => record.status === COURSE_RECORD_STATUS.PASSED)
  if (passed) {
    const code = byId.get(String(passed.course))?.code ?? 'This course'
    throw new AppError(400, `${code} is already passed, so it can't be requested`)
  }
  const normalized = items.map((item) => {
    const course = byId.get(String(item.courseId))
    if (!course) throw new AppError(404, 'One or more courses were not found')
    const creditHours = Number(item.creditHours ?? course.creditHours)
    if (!Number.isInteger(creditHours) || creditHours < 1 || creditHours > course.creditHours) {
      throw new AppError(
        400,
        `Credit hours for ${course.code} must be between 1 and ${course.creditHours}`,
      )
    }
    return { course: course._id, creditHours, isRepeat: attempted.has(String(course._id)) }
  })
  const requestedHours = normalized.reduce((sum, item) => sum + item.creditHours, 0)
  assertCreditLimits(student, requestedHours, 400)
  const duplicate = await ExtraHoursRequest.exists({
    student: student._id,
    term: term._id,
    decision: EXTRA_HOURS_DECISION.PENDING,
  })
  if (duplicate) throw new AppError(409, 'This student already has a pending extra-hours request')
  const request = await ExtraHoursRequest.create({
    reference: await nextReference(REFERENCE_PREFIXES.EXTRA_HOURS_REQUEST),
    student: student._id,
    term: term._id,
    requestedBy: advisor._id,
    items: normalized,
    withBachelorProject: Boolean(withBachelorProject),
    eligibility: eligibility(student, hoursBefore, requestedHours),
    history: [{ status: EXTRA_HOURS_DECISION.PENDING, by: advisor._id, note: 'Request submitted' }],
  })
  // Req 120: the Coordinator is told a request needs their decision.
  const coordinators = await User.find({
    role: ROLES.COORDINATOR,
    accountStatus: ACCOUNT_STATUS.ACTIVE,
  })
    .select('_id')
    .lean()
  for (const coordinator of coordinators)
    await notify(
      coordinator,
      NOTIFICATION_TYPES.ACTION_REQUIRED,
      `Extra-hours request ${request.reference} for ${student.fullName} (${student.studentId}) needs your decision`,
      { link: '/extra-hours-requests' },
    )
  return getRequest(advisor, request._id)
}

export async function decideRequest(coordinator, id, body) {
  assertRequestId(id)
  const decision = body?.decision
  if (![EXTRA_HOURS_DECISION.APPROVED, EXTRA_HOURS_DECISION.REJECTED].includes(decision)) {
    throw new AppError(400, 'Decision must be approved or rejected')
  }
  // Req 87: a response note; required to reject, optional to approve (as in req 69).
  const note = typeof body?.note === 'string' ? body.note.trim() : ''
  if (decision === EXTRA_HOURS_DECISION.REJECTED && !note) {
    throw new AppError(400, 'Give a response note when rejecting')
  }
  const request = await ExtraHoursRequest.findById(id)
  if (!request) throw new AppError(404, 'Extra-hours request not found')
  if (request.decision !== EXTRA_HOURS_DECISION.PENDING) {
    throw new AppError(409, 'Only pending requests can be decided')
  }
  if (decision === EXTRA_HOURS_DECISION.APPROVED) {
    // Recheck current eligibility before the request becomes available for settlement (req 87).
    const student = await User.findById(request.student)
      .select('academicStanding currentSemester')
      .lean()
    if (!student) throw new AppError(404, 'Advising student not found')
    if (student.academicStanding === ACADEMIC_STANDING.PROBATION) {
      throw new AppError(409, 'This student is now on probation and cannot receive extra hours')
    }
    const requestedHours = request.items.reduce((total, item) => total + item.creditHours, 0)
    assertCreditLimits(student, requestedHours, 409)
  }
  request.changeStatus(decision, coordinator, note || undefined, 'decision')
  request.decidedBy = coordinator._id
  request.decidedAt = new Date()
  request.responseNote = note || undefined
  if (decision === EXTRA_HOURS_DECISION.APPROVED) {
    // Req 87: approval makes the request available for the student to settle
    // (Adham's pay-now/defer flow starts from awaitingPaymentChoice).
    request.changeStatus(
      SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE,
      coordinator,
      'Awaiting the student’s payment choice',
      'settlementStatus',
    )
  }
  await request.save()
  await notify(
    request.student,
    NOTIFICATION_TYPES.EXTRA_HOURS_DECIDED,
    `Extra-hours request ${request.reference} was ${decision}`,
    { link: '/payments' },
  )
  const full = await populate(ExtraHoursRequest.findById(request._id)).lean()
  return view(full)
}

export async function withdrawRequest(advisor, id, note) {
  assertRequestId(id)
  const request = await ExtraHoursRequest.findOne({ _id: id, requestedBy: advisor._id })
  if (!request) throw new AppError(404, 'Extra-hours request not found')
  if (request.decision !== EXTRA_HOURS_DECISION.PENDING) {
    throw new AppError(409, 'Only pending requests can be withdrawn')
  }
  request.changeStatus(EXTRA_HOURS_DECISION.WITHDRAWN, advisor, note, 'decision')
  request.decidedBy = advisor._id
  request.decidedAt = new Date()
  request.responseNote = note?.trim()
  await request.save()
  return getRequest(advisor, request._id)
}
