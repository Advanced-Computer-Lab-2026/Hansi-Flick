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
// Req 60 (Mohy): start
import {
  deleteBachelorProject,
  postBachelorProject,
  readBachelorProject,
} from '../controllers/bachelor-project.controller.js'
import { BACHELOR_PROJECT_ROLES } from '../services/bachelor-project.service.js'
// Req 60 (Mohy): end
// MS3 What-if (Mohy)
import {
  postWhatIf,
  postWhatIfSuggestions,
  readWhatIfOptions,
} from '../controllers/what-if.controller.js'
import { WHAT_IF_ROLES } from '../services/academic-projection.service.js'
// End MS3 What-if (Mohy)

// MS3 Recovery (Mohy)
import {
  acceptRecoveryPlan,
  cancelRecoveryPlan,
  completeRecoveryPlan,
  patchRecoveryPlan,
  postRecoveryPlan,
  putMidtermGrades,
  readRecoveryDashboard,
  readRecoveryPlan,
  readRecoveryPlanOptions,
  readStudentRecoveryPlans,
} from '../controllers/recovery-plan.controller.js'
import { STUDENT_ROLES } from '../constants/index.js'
// End MS3 Recovery (Mohy)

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

// MS3 Recovery (Mohy)
// One recovery plan: view (student, plan's Advisor, Coordinator), edit while a draft,
// accept (the student), mid-term grades, cancel and complete (the plan's Advisor).
// Who may act and in which status is checked in the service. Static paths, so they
// are declared before this file's /:id routes.
const RECOVERY_VIEW_ROLES = [...STUDENT_ROLES, ROLES.ADVISOR, ROLES.COORDINATOR]
// Every student on probation with their plan (Coordinator). Before /:planId, so
// "dashboard" is never read as a plan ID.
router.get(
  '/recovery-plans/dashboard',
  authenticate,
  requireRole(ROLES.COORDINATOR),
  readRecoveryDashboard,
)
router.get(
  '/recovery-plans/:planId',
  authenticate,
  requireRole(...RECOVERY_VIEW_ROLES),
  readRecoveryPlan,
)
router.patch('/recovery-plans/:planId', authenticate, requireRole(ROLES.ADVISOR), patchRecoveryPlan)
router.post(
  '/recovery-plans/:planId/accept',
  authenticate,
  requireRole(...STUDENT_ROLES),
  acceptRecoveryPlan,
)
router.put(
  '/recovery-plans/:planId/midterm-grades',
  authenticate,
  requireRole(ROLES.ADVISOR),
  putMidtermGrades,
)
router.post(
  '/recovery-plans/:planId/cancel',
  authenticate,
  requireRole(ROLES.ADVISOR),
  cancelRecoveryPlan,
)
router.post(
  '/recovery-plans/:planId/complete',
  authenticate,
  requireRole(ROLES.ADVISOR),
  completeRecoveryPlan,
)
// End MS3 Recovery (Mohy)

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

// MS3 Recovery (Mohy)
// Create a plan (only the student's assigned Advisor, checked in the service) and list
// the student's plans (the student, their assigned Advisor, Coordinators).
router.post('/:id/recovery-plans', authenticate, requireRole(ROLES.ADVISOR), postRecoveryPlan)
router.get(
  '/:id/recovery-plans',
  authenticate,
  requireRole(...RECOVERY_VIEW_ROLES),
  readStudentRecoveryPlans,
)
// The create/edit form's choices and whether this user can create a plan now.
router.get(
  '/:id/recovery-plans/options',
  authenticate,
  requireRole(...RECOVERY_VIEW_ROLES),
  readRecoveryPlanOptions,
)
// End MS3 Recovery (Mohy)
// MS3 What-if (Mohy)
// Simulate grades, added/dropped courses and retakes; returns current vs projected GPA,
// probation, next-semester allowance and bachelor eligibility. Nothing is saved. The
// student themself or their assigned Advisor is checked in the service (W9).
router.post('/:id/what-if', authenticate, requireRole(...WHAT_IF_ROLES), postWhatIf)
// The courses the planner can grade, drop, retake or add.
router.get('/:id/what-if/options', authenticate, requireRole(...WHAT_IF_ROLES), readWhatIfOptions)
// Up to three plans (courses + worst passing grades) that reach a goal. Read-only.
router.post(
  '/:id/what-if/suggestions',
  authenticate,
  requireRole(...WHAT_IF_ROLES),
  postWhatIfSuggestions,
)
// End MS3 What-if (Mohy)

export default router
