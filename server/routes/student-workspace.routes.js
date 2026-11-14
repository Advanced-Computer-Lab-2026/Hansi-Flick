import { Router } from 'express'
import { ROLES } from '../constants/index.js'
import { readAcademicHistory } from '../controllers/academic-history.controller.js'
import {
  getWorkspaceStudent,
  getSchedulingPreferences,
  listMandatoryCourseCandidates,
} from '../controllers/student-workspace.controller.js'
import {
  downloadTranscript,
  listTranscriptYears,
  readTranscript,
} from '../controllers/transcripts.controller.js'
import authenticate from '../middleware/authenticate.js'
import requireRole from '../middleware/require-role.js'
// Req 59 (Mohy): start
import { getAdvisingDetails } from '../controllers/student-workspace.controller.js'
// Req 59 (Mohy): end
// Req 60 (Mohy): start
import {
  deleteBachelorProject,
  postBachelorProject,
  readBachelorProject,
} from '../controllers/bachelor-project.controller.js'
import { BACHELOR_PROJECT_ROLES } from '../services/bachelor-project.service.js'
// Req 60 (Mohy): end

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
  '/:id/academic-history',
  authenticate,
  requireRole(ROLES.ADVISING_STUDENT, ROLES.ADVISOR, ROLES.COORDINATOR),
  readAcademicHistory,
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

// Req 60 (Mohy): start
// The bachelor project on an advising student's draft schedule (?term=, default current).
router.get(
  '/:id/bachelor-project',
  authenticate,
  requireRole(...BACHELOR_PROJECT_ROLES),
  readBachelorProject,
)
router.post(
  '/:id/bachelor-project',
  authenticate,
  requireRole(...BACHELOR_PROJECT_ROLES),
  postBachelorProject,
)
router.delete(
  '/:id/bachelor-project',
  authenticate,
  requireRole(...BACHELOR_PROJECT_ROLES),
  deleteBachelorProject,
)
// Req 60 (Mohy): end

// Both discovery and transcript reads enforce the same roles and ownership.
const TRANSCRIPT_ROLES = [ROLES.ADVISING_STUDENT, ROLES.ADVISOR, ROLES.COORDINATOR]
router.get(
  '/:id/transcript-years',
  authenticate,
  requireRole(...TRANSCRIPT_ROLES),
  listTranscriptYears,
)
router.get('/:id/transcripts', authenticate, requireRole(...TRANSCRIPT_ROLES), readTranscript)
router.get(
  '/:id/transcripts/pdf',
  authenticate,
  requireRole(...TRANSCRIPT_ROLES),
  downloadTranscript,
)

// Req 59 (Mohy): start
// Read-only: there is deliberately no write route, as the workflow status is derived.
router.get(
  '/:id/advising-details',
  authenticate,
  requireRole(ROLES.ADVISOR, ROLES.COORDINATOR, ROLES.ADMINISTRATOR),
  getAdvisingDetails,
)
// Req 59 (Mohy): end

export default router
