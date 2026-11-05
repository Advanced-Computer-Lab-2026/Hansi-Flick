import { Router } from 'express'
import { ROLES, STUDENT_ROLES, STUDENT_TYPES } from '../constants/index.js'
import { SlotChangeRequest, StudentSchedule, User } from '../models/index.js'
import authenticate from '../middleware/authenticate.js'
import requireRole from '../middleware/require-role.js'
import { getWorkflowStatus } from '../services/workflow.service.js'
import respond from '../utils/respond.js'

const router = Router()

function studentType(role) {
  return role === ROLES.ADVISING_STUDENT ? STUDENT_TYPES.ADVISING : STUDENT_TYPES.NORMAL
}

function requestSummary(request) {
  return {
    _id: request._id,
    type: 'slotChange',
    status: request.status,
    submittedAt: request.submittedAt ?? request.createdAt,
    courseCode: request.course?.code,
    studentId: request.student?.studentId,
  }
}

router.get('/', authenticate, requireRole(ROLES.COORDINATOR), async (req, res) => {
  const students = await User.find({ role: { $in: STUDENT_ROLES } })
    .select('fullName email role studentId assignedAdvisor')
    .populate('assignedAdvisor', 'fullName email')
    .sort({ fullName: 1 })
    .lean()
  const schedules = await StudentSchedule.find({ student: { $in: students.map((s) => s._id) } })
    .sort({ updatedAt: -1 })
    .lean()
  const latest = new Map()
  for (const schedule of schedules) {
    const key = String(schedule.student)
    if (!latest.has(key)) latest.set(key, schedule)
  }
  const pendingRequests = await SlotChangeRequest.find({ status: 'pending' })
    .populate('student', 'studentId')
    .populate('course', 'code')
    .lean()
  const requestsByStudent = new Map()
  for (const request of pendingRequests) {
    const key = String(request.student?._id ?? request.student)
    const list = requestsByStudent.get(key) ?? []
    list.push(requestSummary(request))
    requestsByStudent.set(key, list)
  }

  const search = String(req.query.search ?? '')
    .trim()
    .toLowerCase()
  const rows = []
  for (const student of students) {
    const advisorId = student.assignedAdvisor?._id
      ? String(student.assignedAdvisor._id)
      : 'unassigned'
    const type = studentType(student.role)
    const requests = requestsByStudent.get(String(student._id)) ?? []
    const workflow = await getWorkflowStatus(student, latest.get(String(student._id)) ?? null)
    if (req.query.studentType && req.query.studentType !== type) continue
    if (req.query.advisor && req.query.advisor !== advisorId) continue
    if (req.query.requestType === 'slotChange' && !requests.length) continue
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
