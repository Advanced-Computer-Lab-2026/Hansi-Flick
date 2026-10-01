import { Router } from 'express'
import authenticate from '../middleware/authenticate.js'
import { ROLES, STUDENT_ROLES } from '../constants/index.js'
import respond from '../utils/respond.js'

// Owner: Nour (req 4). Mounted at /api/profile in app.js.
const router = Router()

router.get('/', authenticate, (req, res) => {
  const user = req.user
  const isStudent = STUDENT_ROLES.includes(user.role)

  const data = {
    fullName: user.fullName,
    email: user.email,
    role: user.role,
  }

  if (isStudent) {
    data.studentId = user.studentId
    data.studentType = user.studentType
    data.major = user.major
    data.currentSemester = user.currentSemester
    data.academicStanding = user.academicStanding
  }

  if (user.role === ROLES.ADVISING_STUDENT && user.assignedAdvisor) {
    data.assignedAdvisor = user.assignedAdvisor
  }

  return respond.success(res, { data })
})

export default router