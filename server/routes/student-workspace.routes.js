import { Router } from 'express'
import { ROLES } from '../constants/index.js'
import {
  getWorkspaceStudent,
  getSchedulingPreferences,
  listMandatoryCourseCandidates,
} from '../controllers/student-workspace.controller.js'
import authenticate from '../middleware/authenticate.js'
import requireRole from '../middleware/require-role.js'

// Owner: Mohy (reqs 54–56, 58, 61). Mounted at /api/students in app.js, alongside
// students.routes.js: use sub-paths such as /:id/academic-history and /:id/transcripts.
const router = Router()

router.get(
  '/:id/workspace',
  authenticate,
  requireRole(ROLES.ADVISOR, ROLES.COORDINATOR, ROLES.ADMINISTRATOR),
  getWorkspaceStudent,
)

router.get(
  '/:id/preferences',
  authenticate,
  requireRole(ROLES.ADVISOR, ROLES.COORDINATOR),
  getSchedulingPreferences,
)

router.get(
  '/:id/mandatory-course-candidates',
  authenticate,
  requireRole(ROLES.ADVISOR, ROLES.COORDINATOR),
  listMandatoryCourseCandidates,
)

export default router
