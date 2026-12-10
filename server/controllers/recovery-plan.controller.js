import {
  MESSAGES,
  acceptPlan,
  cancelPlan,
  completePlan,
  createPlan,
  editPlan,
  getDashboard,
  getPlan,
  getPlanOptions,
  listStudentPlans,
  saveMidtermGrades,
} from '../services/recovery-plan.service.js'
import respond from '../utils/respond.js'

// Owner: Mohy (MS3 Recovery). Thin HTTP layer: every rule lives in the service.

// POST /api/students/:id/recovery-plans
export async function postRecoveryPlan(req, res) {
  const data = await createPlan({ user: req.user, studentId: req.params.id, body: req.body })
  respond.success(res, { status: 201, data, message: MESSAGES.CREATED })
}

// GET /api/students/:id/recovery-plans
export async function readStudentRecoveryPlans(req, res) {
  const data = await listStudentPlans({ user: req.user, studentId: req.params.id })
  respond.success(res, { data })
}

// GET /api/students/:id/recovery-plans/options
export async function readRecoveryPlanOptions(req, res) {
  const data = await getPlanOptions({ user: req.user, studentId: req.params.id })
  respond.success(res, { data })
}

// GET /api/students/recovery-plans/dashboard?status=&progress=&advisor=&search=
export async function readRecoveryDashboard(req, res) {
  const data = await getDashboard({ query: req.query ?? {} })
  respond.success(res, { data })
}

// GET /api/students/recovery-plans/:planId
export async function readRecoveryPlan(req, res) {
  const data = await getPlan({ user: req.user, planId: req.params.planId })
  respond.success(res, { data })
}

// PATCH /api/students/recovery-plans/:planId
export async function patchRecoveryPlan(req, res) {
  const data = await editPlan({ user: req.user, planId: req.params.planId, body: req.body })
  respond.success(res, { data, message: MESSAGES.UPDATED })
}

// POST /api/students/recovery-plans/:planId/accept
export async function acceptRecoveryPlan(req, res) {
  const data = await acceptPlan({ user: req.user, planId: req.params.planId })
  respond.success(res, { data, message: MESSAGES.ACCEPTED })
}

// PUT /api/students/recovery-plans/:planId/midterm-grades
export async function putMidtermGrades(req, res) {
  const data = await saveMidtermGrades({
    user: req.user,
    planId: req.params.planId,
    body: req.body,
  })
  respond.success(res, { data, message: MESSAGES.GRADES_SAVED })
}

// POST /api/students/recovery-plans/:planId/cancel
export async function cancelRecoveryPlan(req, res) {
  const data = await cancelPlan({ user: req.user, planId: req.params.planId, body: req.body })
  respond.success(res, { data, message: MESSAGES.CANCELLED })
}

// POST /api/students/recovery-plans/:planId/complete
export async function completeRecoveryPlan(req, res) {
  const data = await completePlan({ user: req.user, planId: req.params.planId })
  respond.success(res, { data, message: MESSAGES.COMPLETED })
}
