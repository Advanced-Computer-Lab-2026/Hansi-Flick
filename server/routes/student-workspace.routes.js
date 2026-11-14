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
// Req 64 (Mohy)
import {
  createRemovalRequest,
  readRemovalRequests,
} from '../controllers/mandatory-removal.controller.js'
// End Req 64 (Mohy)
// Req 65 (Mohy)
import { listRemovalRequestsForCoordinator } from '../controllers/mandatory-removal.controller.js'
// End Req 65 (Mohy)
// Req 68 (Mohy)
import { readRemovalRequestDetails } from '../controllers/mandatory-removal.controller.js'
// End Req 68 (Mohy)
// Req 69 (Mohy)
import { decideRemovalRequestForCoordinator } from '../controllers/mandatory-removal.controller.js'
// End Req 69 (Mohy)
// Req 59 (Mohy): start
import { getAdvisingDetails } from '../controllers/student-workspace.controller.js'
// Req 59 (Mohy): end

// Owner: Mohy (reqs 54–56, 58, 61). Mounted at /api/students in app.js, alongside
// students.routes.js: use sub-paths such as /:id/academic-history and /:id/transcripts.
const router = Router()

// Req 65 (Mohy)
// Every mandatory-course removal request, newest first (Coordinator). Two segments on
// purpose: students.routes.js is mounted first at /api/students and its GET /:id would
// catch a one-segment path. Declared before this file's /:id routes.
router.get(
  '/mandatory-removal-requests/list',
  authenticate,
  requireRole(ROLES.COORDINATOR),
  listRemovalRequestsForCoordinator,
)
// End Req 65 (Mohy)

// Req 68 (Mohy)
// One removal request's details (Coordinator). After /list, so "list" is never read as
// an ID, and before this file's /:id routes.
router.get(
  '/mandatory-removal-requests/:requestId',
  authenticate,
  requireRole(ROLES.COORDINATOR),
  readRemovalRequestDetails,
)
// End Req 68 (Mohy)

// Req 69 (Mohy)
// The Coordinator approves or rejects a pending removal request.
router.patch(
  '/mandatory-removal-requests/:requestId/decision',
  authenticate,
  requireRole(ROLES.COORDINATOR),
  decideRemovalRequestForCoordinator,
)
// End Req 69 (Mohy)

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

// Req 64 (Mohy)
// An Advisor requests the removal of a mandatory course and gives the reason. Only the
// assigned Advisor may submit (checked in the service).
router.get(
  '/:id/mandatory-removal-requests',
  authenticate,
  requireRole(ROLES.ADVISOR),
  readRemovalRequests,
)
router.post(
  '/:id/mandatory-removal-requests',
  authenticate,
  requireRole(ROLES.ADVISOR),
  createRemovalRequest,
)
// End Req 64 (Mohy)

export default router
