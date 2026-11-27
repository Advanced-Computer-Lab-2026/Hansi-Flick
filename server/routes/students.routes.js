import { Router } from 'express'
import {
  ACCOUNT_STATUS,
  REQUEST_DECISION,
  ROLES,
  STUDENT_ROLES,
  STUDENT_TYPES,
} from '../constants/index.js'
import { ExitExamRequest, StudentSchedule, User } from '../models/index.js'
import authenticate from '../middleware/authenticate.js'
import requireRole from '../middleware/require-role.js'
import {
  PENDING_REQUEST_TYPES,
  deriveWorkflowStatus,
  getWorkflowStatus,
  loadWorkflowActivity,
  pendingRequestTypes,
} from '../services/workflow.service.js'
import AppError from '../utils/app-error.js'
import respond from '../utils/respond.js'

// Owner: Abdelrahman (reqs 6–10, 50–53). Mounted at /api/students in app.js.
const router = Router()

const COORDINATOR_OR_ADMIN = [ROLES.COORDINATOR, ROLES.ADMINISTRATOR]
const STAFF = [ROLES.ADVISOR, ...COORDINATOR_OR_ADMIN]
const STUDENT_FIELDS =
  'fullName email role accountStatus studentId faculty major currentSemester gpa academicStanding completedHours studyGroup assignedAdvisor advisingReasons updatedAt'

function studentTypeFor(role) {
  if (role === ROLES.NORMAL_STUDENT) return STUDENT_TYPES.NORMAL
  if (role === ROLES.ADVISING_STUDENT) return STUDENT_TYPES.ADVISING
  return null
}

function advisorSummary(advisor) {
  if (!advisor) return null
  return {
    _id: advisor._id,
    fullName: advisor.fullName,
    email: advisor.email,
  }
}

async function latestSchedulesFor(students) {
  const ids = students.map((student) => student._id)
  const schedules = await StudentSchedule.find({ student: { $in: ids } })
    .sort({ updatedAt: -1 })
    .lean()
  const latest = new Map()
  for (const schedule of schedules) {
    const key = String(schedule.student)
    if (!latest.has(key)) latest.set(key, schedule)
  }
  return latest
}

function toStudentSummary(student, workflow, pendingTypes) {
  return {
    _id: student._id,
    fullName: student.fullName,
    email: student.email,
    role: student.role,
    studentType: studentTypeFor(student.role),
    accountStatus: student.accountStatus,
    studentId: student.studentId,
    faculty: student.faculty,
    major: student.major,
    currentSemester: student.currentSemester,
    gpa: student.gpa,
    academicStanding: student.academicStanding,
    completedHours: student.completedHours,
    studyGroup: student.studyGroup,
    assignedAdvisor: advisorSummary(student.assignedAdvisor),
    advisingReasons: student.advisingReasons ?? [],
    status: workflow.status,
    blockingStep: workflow.blockingStep,
    updatedAt: workflow.updatedAt ?? student.updatedAt ?? null,
    ...(pendingTypes && { pendingRequestTypes: pendingTypes }),
  }
}

function matchesFilters(student, query) {
  const search = String(query.search ?? '')
    .trim()
    .toLowerCase()
  if (
    search &&
    ![student.fullName, student.email, student.studentId]
      .filter(Boolean)
      .some((value) => value.toLowerCase().includes(search))
  ) {
    return false
  }

  const equals = [
    ['studentType', student.studentType],
    ['major', student.major],
    ['academicStanding', student.academicStanding],
    ['workflowStatus', student.status],
    ['blockingStep', student.blockingStep],
    ['accountStatus', student.accountStatus],
  ]
  for (const [key, value] of equals) {
    if (query[key] && query[key] !== value) return false
  }

  if (query.currentSemester && String(student.currentSemester) !== String(query.currentSemester)) {
    return false
  }

  if (query.assignedAdvisor) {
    const advisorId = student.assignedAdvisor?._id ? String(student.assignedAdvisor._id) : null
    if (query.assignedAdvisor === 'unassigned' ? advisorId : advisorId !== query.assignedAdvisor) {
      return false
    }
  }

  return true
}

async function findStudents({ role, query = {} } = {}) {
  const roles = role ? [role] : STUDENT_ROLES
  const students = await User.find({ role: { $in: roles } })
    .select(STUDENT_FIELDS)
    .populate('assignedAdvisor', 'fullName email')
    .sort({ fullName: 1 })
    .lean()
  const schedules = await latestSchedulesFor(students)
  const now = Date.now()
  const [activity, exitExams] = await Promise.all([
    loadWorkflowActivity(students, schedules, now),
    ExitExamRequest.find({
      student: { $in: students.map((student) => student._id) },
      status: REQUEST_DECISION.PENDING,
    })
      .select('student')
      .lean(),
  ])
  const waitingExitExam = new Set(exitExams.map((request) => String(request.student)))
  const summaries = students.map((student) => {
    const key = String(student._id)
    // Req 52: pending-request types for the Advisor's filter.
    const pendingTypes = pendingRequestTypes(activity.get(key))
    if (waitingExitExam.has(key)) pendingTypes.push(PENDING_REQUEST_TYPES.EXIT_EXAM)
    return toStudentSummary(
      student,
      deriveWorkflowStatus(student, schedules.get(key), activity.get(key), now),
      pendingTypes,
    )
  })
  return summaries.filter((student) => matchesFilters(student, query))
}

async function findStudentById(id) {
  const student = await User.findOne({ _id: id, role: { $in: STUDENT_ROLES } })
    .select(STUDENT_FIELDS)
    .populate('assignedAdvisor', 'fullName email')
    .lean()
  if (!student) throw new AppError(404, 'Student not found')
  const schedules = await latestSchedulesFor([student])
  return toStudentSummary(
    student,
    await getWorkflowStatus(student, schedules.get(String(student._id)) ?? null),
  )
}

// Req 50–52: Advisors can view and filter every advising student, not only their
// own assignments. The "My assigned students" filter is applied by the query.
router.get('/advising', authenticate, requireRole(ROLES.ADVISOR), async (req, res) => {
  const query = { ...req.query }
  if (query.assignedAdvisor === 'me') query.assignedAdvisor = String(req.user._id)
  const students = await findStudents({ role: ROLES.ADVISING_STUDENT, query })
  respond.success(res, { data: students })
})

// Req 6–9: Coordinators and Administrators see every student type.
router.get('/', authenticate, requireRole(...COORDINATOR_OR_ADMIN), async (req, res) => {
  const students = await findStudents({ query: req.query })
  respond.success(res, { data: students })
})

// Req 9 and 53: open a selected student from either list. The Student Workspace
// owns deeper academic tabs; this endpoint supplies the directory summary.
router.get('/:id', authenticate, requireRole(...STAFF), async (req, res) => {
  const student = await findStudentById(req.params.id)
  respond.success(res, { data: student })
})

// Req 10: only Administrators can change account status. The User document is
// saved rather than replaced so academic, scheduling and audit data remain intact.
router.patch(
  '/:id/account-status',
  authenticate,
  requireRole(ROLES.ADMINISTRATOR),
  async (req, res) => {
    const { accountStatus } = req.body ?? {}
    if (!Object.values(ACCOUNT_STATUS).includes(accountStatus)) {
      throw new AppError(400, 'Account status must be active or inactive')
    }

    const student = await User.findOne({ _id: req.params.id, role: { $in: STUDENT_ROLES } })
    if (!student) throw new AppError(404, 'Student not found')

    student.accountStatus = accountStatus
    await student.save()

    const summary = await findStudentById(student._id)
    respond.success(res, {
      data: summary,
      message:
        accountStatus === ACCOUNT_STATUS.ACTIVE ? 'Account activated' : 'Account deactivated',
    })
  },
)

export default router
