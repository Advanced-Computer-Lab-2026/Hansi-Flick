import { Router } from 'express'
import authenticate from '../middleware/authenticate.js'
import { ROLES, STUDENT_ROLES } from '../constants/index.js'
import respond from '../utils/respond.js'
import User from '../models/user.model.js'
import { getWorkflowStatus } from '../services/workflow.service.js'

// Owner: Nour (req 4). Mounted at /api/profile in app.js.
const router = Router()

router.get('/', authenticate, async (req, res) => {
  const user = req.user
  const isStudent = STUDENT_ROLES.includes(user.role)

  const data = {
    fullName: user.fullName,
    email: user.email,
    role: user.role,
  }

  if (isStudent) {
    // Fetch populated user for advisor details and workflow status
    const populatedUser = await User.findById(user._id).populate(
      'assignedAdvisor',
      'fullName email',
    )

    data.studentId = populatedUser.studentId
    data.studentType = populatedUser.studentType
    data.major = populatedUser.major
    data.currentSemester = populatedUser.currentSemester
    data.academicStanding = populatedUser.academicStanding

    // Req 4: Get schedule status
    const workflow = await getWorkflowStatus(populatedUser)
    data.workflowStatus = {
      status: workflow.status,
      blockingStep: workflow.blockingStep,
    }

    if (populatedUser.role === ROLES.ADVISING_STUDENT && populatedUser.assignedAdvisor) {
      data.assignedAdvisor = populatedUser.assignedAdvisor
    }
  }

  return respond.success(res, { data })
})

export default router
