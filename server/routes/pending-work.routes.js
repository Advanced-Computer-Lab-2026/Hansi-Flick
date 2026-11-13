import { Router } from 'express'
import {
  EXTRA_HOURS_DECISION,
  REQUEST_DECISION,
  ROLES,
  SCHEDULE_STATUS,
  SLOT_CHANGE_STATUS,
  STUDENT_ROLES,
  STUDENT_TYPES,
  SWAP_REQUEST_STATUS,
} from '../constants/index.js'
import {
  ExitExamRequest,
  ExtraHoursRequest,
  MandatoryRemovalRequest,
  SlotChangeRequest,
  StudentSchedule,
  SwapRequest,
  User,
} from '../models/index.js'
import authenticate from '../middleware/authenticate.js'
import requireRole from '../middleware/require-role.js'
import { getWorkflowStatus } from '../services/workflow.service.js'
import respond from '../utils/respond.js'

const router = Router()
const PENDING_REQUEST_TYPES = Object.freeze({
  SLOT_CHANGE: 'slotChange',
  GROUP_SWAP: 'groupSwap',
  MANDATORY_REMOVAL: 'mandatoryRemoval',
  EXIT_EXAM: 'exitExam',
  EXTRA_HOURS: 'extraHours',
  SCHEDULE_DRAFT: 'scheduleDraft',
  SCHEDULE_REVIEW: 'scheduleReview',
})

function studentType(role) {
  return role === ROLES.ADVISING_STUDENT ? STUDENT_TYPES.ADVISING : STUDENT_TYPES.NORMAL
}

function requestSummary(request, type) {
  return {
    _id: request._id,
    type,
    status: request.status ?? request.decision,
    submittedAt: request.submittedAt ?? request.createdAt,
    courseCode: request.course?.code,
    studentId: request.student?.studentId,
  }
}

function addRequest(requestsByStudent, request, type) {
  const key = String(request.student?._id ?? request.student)
  const requests = requestsByStudent.get(key) ?? []
  requests.push(requestSummary(request, type))
  requestsByStudent.set(key, requests)
}

router.get('/', authenticate, requireRole(ROLES.COORDINATOR), async (req, res) => {
  const students = await User.find({ role: { $in: STUDENT_ROLES } })
    .select('fullName email role studentId assignedAdvisor')
    .populate('assignedAdvisor', 'fullName email')
    .sort({ fullName: 1 })
    .lean()
  const studentIds = students.map((student) => student._id)
  const [schedules, slotChanges, swaps, removals, exitExams, extraHours] = await Promise.all([
    StudentSchedule.find({ student: { $in: studentIds } })
      .sort({ updatedAt: -1 })
      .lean(),
    SlotChangeRequest.find({ status: SLOT_CHANGE_STATUS.PENDING })
      .populate('student', 'studentId')
      .populate('course', 'code')
      .lean(),
    SwapRequest.find({ status: SWAP_REQUEST_STATUS.OPEN }).populate('student', 'studentId').lean(),
    MandatoryRemovalRequest.find({ status: REQUEST_DECISION.PENDING })
      .populate('student', 'studentId')
      .populate('course', 'code')
      .lean(),
    ExitExamRequest.find({ status: REQUEST_DECISION.PENDING })
      .populate('student', 'studentId')
      .populate('course', 'code')
      .lean(),
    ExtraHoursRequest.find({ decision: EXTRA_HOURS_DECISION.PENDING })
      .populate('student', 'studentId')
      .lean(),
  ])

  const latest = new Map()
  for (const schedule of schedules) {
    const key = String(schedule.student)
    if (!latest.has(key)) latest.set(key, schedule)
  }

  const requestsByStudent = new Map()
  for (const request of slotChanges)
    addRequest(requestsByStudent, request, PENDING_REQUEST_TYPES.SLOT_CHANGE)
  for (const request of swaps)
    addRequest(requestsByStudent, request, PENDING_REQUEST_TYPES.GROUP_SWAP)
  for (const request of removals)
    addRequest(requestsByStudent, request, PENDING_REQUEST_TYPES.MANDATORY_REMOVAL)
  for (const request of exitExams)
    addRequest(requestsByStudent, request, PENDING_REQUEST_TYPES.EXIT_EXAM)
  for (const request of extraHours)
    addRequest(requestsByStudent, request, PENDING_REQUEST_TYPES.EXTRA_HOURS)

  const search = String(req.query.search ?? '')
    .trim()
    .toLowerCase()
  const rows = []
  for (const student of students) {
    const advisorId = student.assignedAdvisor?._id
      ? String(student.assignedAdvisor._id)
      : 'unassigned'
    const type = studentType(student.role)
    const schedule = latest.get(String(student._id)) ?? null
    const workflow = await getWorkflowStatus(student, schedule)
    const requests = [...(requestsByStudent.get(String(student._id)) ?? [])]

    // Draft and review schedules are pending coordinator/advisor work even though
    // they are represented by StudentSchedule rather than a separate request model.
    if (student.role === ROLES.ADVISING_STUDENT && schedule?.status === SCHEDULE_STATUS.DRAFT) {
      requests.push({
        _id: `${schedule._id}:draft`,
        type: PENDING_REQUEST_TYPES.SCHEDULE_DRAFT,
        status: SCHEDULE_STATUS.DRAFT,
        submittedAt: schedule.updatedAt ?? schedule.createdAt,
        studentId: student.studentId,
      })
    }
    if (
      student.role === ROLES.ADVISING_STUDENT &&
      schedule?.status === SCHEDULE_STATUS.READY_FOR_STUDENT_REVIEW
    ) {
      requests.push({
        _id: `${schedule._id}:review`,
        type: PENDING_REQUEST_TYPES.SCHEDULE_REVIEW,
        status: SCHEDULE_STATUS.READY_FOR_STUDENT_REVIEW,
        submittedAt: schedule.readyForReviewAt ?? schedule.updatedAt ?? schedule.createdAt,
        studentId: student.studentId,
      })
    }

    if (req.query.studentType && req.query.studentType !== type) continue
    if (req.query.advisor && req.query.advisor !== advisorId) continue
    if (
      req.query.requestType &&
      !requests.some((request) => request.type === req.query.requestType)
    ) {
      continue
    }
    if (
      search &&
      ![student.fullName, student.email, student.studentId].some((value) =>
        value?.toLowerCase().includes(search),
      )
    )
      continue

    rows.push({
      _id: student._id,
      fullName: student.fullName,
      email: student.email,
      studentId: student.studentId,
      studentType: type,
      advisor: student.assignedAdvisor,
      workflowStatus: workflow.status,
      blockingStep: workflow.blockingStep,
      updatedAt: workflow.updatedAt ?? student.updatedAt,
      pendingRequests: requests,
      pendingRequestCount: requests.length,
    })
  }

  const grouped = rows.reduce(
    (result, row) => {
      result.byStudentType[row.studentType] = (result.byStudentType[row.studentType] ?? 0) + 1
      result.byAdvisor[row.advisor?._id ?? 'unassigned'] =
        (result.byAdvisor[row.advisor?._id ?? 'unassigned'] ?? 0) + 1
      for (const request of row.pendingRequests) {
        result.byRequestType[request.type] = (result.byRequestType[request.type] ?? 0) + 1
      }
      return result
    },
    { byStudentType: {}, byRequestType: {}, byAdvisor: {} },
  )
  respond.success(res, { data: { rows, grouped } })
})

export default router
