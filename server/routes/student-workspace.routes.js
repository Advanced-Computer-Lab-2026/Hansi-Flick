import { Router } from 'express'
import { ROLES } from '../constants/index.js'
import { readAcademicHistory } from '../controllers/academic-history.controller.js'
// Req 62 (Mohy)
import { createDraft, readDraft } from '../controllers/draft-schedule.controller.js'
// End Req 62 (Mohy)
// Req 63 (Mohy)
import {
  readMandatoryCourses,
  updateMandatoryCourses,
} from '../controllers/mandatory-courses.controller.js'
// End Req 63 (Mohy)
// Req 70 (Mohy)
import { readEligibleCourses } from '../controllers/eligible-courses.controller.js'
import { ELIGIBLE_COURSE_ROLES } from '../services/eligible-courses.service.js'
// End Req 70 (Mohy)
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

// Req 62 (Mohy)
// Create an open draft schedule (POST) and read the term's schedule plus preferences
// (GET). Who may create is checked in the service (assigned Advisor or Coordinator);
// any Advisor or Coordinator may read, as in reqs 50-53 and 58.
const DRAFT_SCHEDULE_ROLES = [ROLES.ADVISOR, ROLES.COORDINATOR]
router.post('/:id/draft-schedule', authenticate, requireRole(...DRAFT_SCHEDULE_ROLES), createDraft)
router.get('/:id/draft-schedule', authenticate, requireRole(...DRAFT_SCHEDULE_ROLES), readDraft)
// End Req 62 (Mohy)

// Req 63 (Mohy)
// Select the mandatory courses in an advising student's draft. Any Advisor or
// Coordinator may read; who may save (assigned Advisor or Coordinator) is checked in
// the service, as in req 62.
const MANDATORY_COURSE_ROLES = [ROLES.ADVISOR, ROLES.COORDINATOR]
router.get(
  '/:id/mandatory-courses',
  authenticate,
  requireRole(...MANDATORY_COURSE_ROLES),
  readMandatoryCourses,
)
router.put(
  '/:id/draft-schedule/mandatory-courses',
  authenticate,
  requireRole(...MANDATORY_COURSE_ROLES),
  updateMandatoryCourses,
)
// End Req 63 (Mohy)

// Req 70 (Mohy)
// The other courses an advising student can take this term. Read-only; any Advisor or
// a Coordinator may view (D7: Administrator 403).
router.get(
  '/:id/eligible-courses',
  authenticate,
  requireRole(...ELIGIBLE_COURSE_ROLES),
  readEligibleCourses,
)
// End Req 70 (Mohy)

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
