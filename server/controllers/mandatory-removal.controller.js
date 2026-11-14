import {
  MESSAGES,
  getRemovalOverview,
  // Req 65 (Mohy)
  listRemovalRequests,
  // End Req 65 (Mohy)
  // Req 68 (Mohy)
  getRemovalRequestDetails,
  // End Req 68 (Mohy)
  // Req 69 (Mohy)
  DECISION_MESSAGES,
  decideRemovalRequest,
  // End Req 69 (Mohy)
  submitRemovalRequest,
} from '../services/mandatory-removal.service.js'
import AppError from '../utils/app-error.js'
// Req 69 (Mohy)
import { REQUEST_DECISION } from '../constants/index.js'
// End Req 69 (Mohy)
import respond from '../utils/respond.js'

// Owner: Mohy (req 64). Thin HTTP layer: every rule lives in the service.

// GET /api/students/:id/mandatory-removal-requests?term=
export async function readRemovalRequests(req, res) {
  const term = req.query?.term
  if (term !== undefined && typeof term !== 'string') throw new AppError(400, MESSAGES.INVALID_TERM)
  const data = await getRemovalOverview({
    user: req.user,
    studentId: req.params.id,
    termId: term || undefined,
  })
  respond.success(res, { data })
}

// POST /api/students/:id/mandatory-removal-requests
// body: { course, reason, explanation, term? }
export async function createRemovalRequest(req, res) {
  const data = await submitRemovalRequest({
    user: req.user,
    studentId: req.params.id,
    body: req.body,
  })
  respond.success(res, { status: 201, data, message: MESSAGES.SUBMITTED })
}

// Req 65 (Mohy)
// GET /api/students/mandatory-removal-requests/list?search=&advisor=&status=&from=&to=
export async function listRemovalRequestsForCoordinator(req, res) {
  const data = await listRemovalRequests(req.query ?? {})
  respond.success(res, { data })
}
// End Req 65 (Mohy)

// Req 68 (Mohy)
// GET /api/students/mandatory-removal-requests/:requestId
export async function readRemovalRequestDetails(req, res) {
  const data = await getRemovalRequestDetails(req.params.requestId)
  respond.success(res, { data })
}
// End Req 68 (Mohy)

// Req 69 (Mohy)
// PATCH /api/students/mandatory-removal-requests/:requestId/decision
// body: { decision: 'approved' | 'rejected', note? }
export async function decideRemovalRequestForCoordinator(req, res) {
  const data = await decideRemovalRequest({
    user: req.user,
    requestId: req.params.requestId,
    body: req.body,
  })
  const message =
    data.request.status === REQUEST_DECISION.APPROVED
      ? DECISION_MESSAGES.APPROVED
      : DECISION_MESSAGES.REJECTED
  respond.success(res, { data, message })
}
// End Req 69 (Mohy)
