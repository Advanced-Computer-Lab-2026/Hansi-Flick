import mongoose from 'mongoose'
import {
  ACADEMIC_STANDING,
  EXTRA_HOURS_DECISION,
  ROLES,
  REFERENCE_PREFIXES,
  getCreditAllowance,
} from '../constants/index.js'
import { Course, ExtraHoursRequest, Term, User } from '../models/index.js'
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

function eligibility(student, hours) {
  const standardAllowance = getCreditAllowance(student.currentSemester, student.academicStanding)
  return {
    standardAllowance,
    hoursBefore: Math.max(0, (standardAllowance ?? 0) - 1),
    hoursAfter: Math.max(0, (standardAllowance ?? 0) - 1) + hours,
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

export async function listRequests(user, decision) {
  const filter = {}
  if (user.role === ROLES.ADVISOR) filter.requestedBy = user._id
  if (decision && Object.values(EXTRA_HOURS_DECISION).includes(decision)) filter.decision = decision
  const requests = await populate(
    ExtraHoursRequest.find(filter).sort({ createdAt: -1, _id: -1 }),
  ).lean()
  return requests.map(view)
}

export async function getRequestOptions(advisor) {
  const [students, courses, term] = await Promise.all([
    User.find({ role: ROLES.ADVISING_STUDENT, assignedAdvisor: advisor._id })
      .select('fullName studentId currentSemester academicStanding')
      .sort({ fullName: 1 })
      .lean(),
    Course.find().select('code name creditHours').sort({ code: 1 }).lean(),
    Term.findCurrent(),
  ])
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

export async function createRequest(advisor, body) {
  const { studentId, termId, items, withBachelorProject = false } = body ?? {}
  if (!studentId || !Array.isArray(items) || items.length === 0) {
    throw new AppError(400, 'Student and at least one course are required')
  }
  const student = await findStudentForAdvisor(advisor, studentId)
  const term = termId ? await Term.findById(termId) : await Term.findCurrent()
  if (!term) throw new AppError(400, 'No academic term is available')
  const courseIds = items.map((item) => item.courseId)
  if (courseIds.some((id) => !mongoose.isObjectIdOrHexString(id))) {
    throw new AppError(400, 'Each course must have a valid ID')
  }
  const courses = await Course.find({ _id: { $in: courseIds } }).select('creditHours')
  const byId = new Map(courses.map((course) => [String(course._id), course]))
  const normalized = items.map((item) => {
    const course = byId.get(String(item.courseId))
    if (!course) throw new AppError(404, 'One or more courses were not found')
    const creditHours = Number(item.creditHours ?? course.creditHours)
    if (!Number.isInteger(creditHours) || creditHours < 1 || creditHours > course.creditHours) {
      throw new AppError(
        400,
        `Credit hours for ${course._id} must be between 1 and ${course.creditHours}`,
      )
    }
    return { course: course._id, creditHours, isRepeat: Boolean(item.isRepeat) }
  })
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
    eligibility: eligibility(
      student,
      normalized.reduce((sum, item) => sum + item.creditHours, 0),
    ),
    history: [{ status: EXTRA_HOURS_DECISION.PENDING, by: advisor._id, note: 'Request submitted' }],
  })
  return getRequest(advisor, request._id)
}

export async function decideRequest(coordinator, id, body) {
  assertRequestId(id)
  const decision = body?.decision
  if (![EXTRA_HOURS_DECISION.APPROVED, EXTRA_HOURS_DECISION.REJECTED].includes(decision)) {
    throw new AppError(400, 'Decision must be approved or rejected')
  }
  const request = await ExtraHoursRequest.findById(id)
  if (!request) throw new AppError(404, 'Extra-hours request not found')
  if (request.decision !== EXTRA_HOURS_DECISION.PENDING) {
    throw new AppError(409, 'Only pending requests can be decided')
  }
  request.changeStatus(decision, coordinator, body.note, 'decision')
  request.decidedBy = coordinator._id
  request.decidedAt = new Date()
  request.responseNote = body.note?.trim()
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
