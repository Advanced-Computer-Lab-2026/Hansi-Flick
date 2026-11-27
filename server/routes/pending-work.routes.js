import { Router } from 'express'
import {
  ADVISING_WORKFLOW_STATUS,
  EXTRA_HOURS_DECISION,
  REQUEST_DECISION,
  ROLES,
  SCHEDULE_STATUS,
  SETTLEMENT_STATUS,
  SLOT_CHANGE_STATUS,
  STUDENT_ROLES,
  STUDENT_TYPES,
  SWAP_REQUEST_STATUS,
} from '../constants/index.js'
import { ExitExamRequest, StudentSchedule, User } from '../models/index.js'
import authenticate from '../middleware/authenticate.js'
import requireRole from '../middleware/require-role.js'
import { deriveWorkflowStatus, loadWorkflowActivity } from '../services/workflow.service.js'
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
  SCHEDULE_PROCESS: 'scheduleProcess',
})

function studentType(role) {
  return role === ROLES.ADVISING_STUDENT ? STUDENT_TYPES.ADVISING : STUDENT_TYPES.NORMAL
}

function requestSummary(request, type) {
  return {
    _id: request._id,
    type,
    status: request.status ?? request.settlementStatus ?? request.decision,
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
  const [schedules, exitExams] = await Promise.all([
    StudentSchedule.find({ student: { $in: studentIds } })
      .sort({ updatedAt: -1 })
      .lean(),
    ExitExamRequest.find({ student: { $in: studentIds }, status: REQUEST_DECISION.PENDING })
      .populate('student', 'studentId')
      .populate('course', 'code')
      .lean(),
  ])

  const latest = new Map()
  for (const schedule of schedules) {
    const key = String(schedule.student)
    if (!latest.has(key)) latest.set(key, schedule)
  }

  const now = Date.now()
  const activity = await loadWorkflowActivity(students, latest, now, true)
  const requestsByStudent = new Map()
  for (const request of exitExams)
    addRequest(requestsByStudent, request, PENDING_REQUEST_TYPES.EXIT_EXAM)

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
    const key = String(student._id)
    const studentActivity = activity.get(key)
    const workflow = deriveWorkflowStatus(student, schedule, studentActivity, now)
    const requests = [...(requestsByStudent.get(key) ?? [])]
    function addPending(request, type) {
      requests.push({ ...requestSummary(request, type), studentId: student.studentId })
    }
    for (const request of studentActivity.slotChanges) {
      if (request.status === SLOT_CHANGE_STATUS.PENDING)
        addPending(request, PENDING_REQUEST_TYPES.SLOT_CHANGE)
    }
    for (const request of studentActivity.removals) {
      if (request.status === REQUEST_DECISION.PENDING)
        addPending(request, PENDING_REQUEST_TYPES.MANDATORY_REMOVAL)
    }
    for (const request of studentActivity.extraHours) {
      if (
        request.decision === EXTRA_HOURS_DECISION.PENDING ||
        (request.decision === EXTRA_HOURS_DECISION.APPROVED &&
          [SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE, SETTLEMENT_STATUS.FAILED].includes(
            request.settlementStatus,
          ))
      )
        addPending(request, PENDING_REQUEST_TYPES.EXTRA_HOURS)
    }
    const completedSwaps = []
    for (const swap of studentActivity.swaps) {
      const summary = {
        ...requestSummary(swap, PENDING_REQUEST_TYPES.GROUP_SWAP),
        studentId: student.studentId,
      }
      if (swap.status === SWAP_REQUEST_STATUS.OPEN) requests.push(summary)
      if (swap.status === SWAP_REQUEST_STATUS.COMPLETED) completedSwaps.push(summary)
    }

    // Keep draft work visible when another request takes priority in the workflow status.
    const needsDraft =
      type === STUDENT_TYPES.ADVISING &&
      (schedule?.status === SCHEDULE_STATUS.DRAFT || (!schedule && requests.length > 0))
    if (needsDraft || workflow.status === ADVISING_WORKFLOW_STATUS.REOPENED) {
      requests.push({
        _id: `${schedule?._id ?? student._id}:draft`,
        type: PENDING_REQUEST_TYPES.SCHEDULE_DRAFT,
        status: schedule ? SCHEDULE_STATUS.DRAFT : ADVISING_WORKFLOW_STATUS.NOT_STARTED,
        submittedAt: schedule?.updatedAt ?? schedule?.createdAt ?? null,
        studentId: student.studentId,
      })
    }
    if (workflow.status === ADVISING_WORKFLOW_STATUS.READY_FOR_STUDENT_REVIEW) {
      requests.push({
        _id: `${schedule._id}:review`,
        type: PENDING_REQUEST_TYPES.SCHEDULE_REVIEW,
        status: SCHEDULE_STATUS.READY_FOR_STUDENT_REVIEW,
        submittedAt: schedule.readyForReviewAt ?? schedule.updatedAt ?? schedule.createdAt,
        studentId: student.studentId,
      })
    }

    if (
      workflow.status === ADVISING_WORKFLOW_STATUS.READY_TO_PROCESS ||
      (workflow.status === ADVISING_WORKFLOW_STATUS.DEFERRED_TO_NEXT_INSTALLMENT &&
        schedule?.status === SCHEDULE_STATUS.READY_FOR_STUDENT_REVIEW)
    ) {
      requests.push({
        _id: `${schedule._id}:process`,
        type: PENDING_REQUEST_TYPES.SCHEDULE_PROCESS,
        status: workflow.status,
        submittedAt: workflow.updatedAt,
        studentId: student.studentId,
      })
    }

    if (req.query.studentType && req.query.studentType !== type) continue
    if (req.query.advisor && req.query.advisor !== advisorId) continue
    if (
      req.query.requestType &&
      ![...requests, ...completedSwaps].some((request) => request.type === req.query.requestType)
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
      completedSwaps,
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
