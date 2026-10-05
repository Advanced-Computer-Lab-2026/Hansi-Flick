import { Router } from 'express'
import { ROLES } from '../constants/index.js'
import { readAcademicHistory } from '../controllers/academic-history.controller.js'
import authenticate from '../middleware/authenticate.js'
import requireRole from '../middleware/require-role.js'

// Owner: Mohy (reqs 54–56, 58, 61). Mounted at /api/students in app.js, alongside
// students.routes.js: use sub-paths such as /:id/academic-history and /:id/transcripts.
const router = Router()

router.get(
  '/:id/academic-history',
  authenticate,
  requireRole(ROLES.ADVISING_STUDENT, ROLES.ADVISOR, ROLES.COORDINATOR),
  readAcademicHistory,
)

export default router
