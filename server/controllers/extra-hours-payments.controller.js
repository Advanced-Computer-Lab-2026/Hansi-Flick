import {
  getApprovedRequest,
  listApprovedRequests,
  listPayments,
} from '../services/extra-hours-payments.service.js'
import respond from '../utils/respond.js'

// Owner: Adham (reqs 88, 90-95, 97). Thin handlers: the rules live in the service.

// Req 88: the logged-in advising student's approved extra-hours requests.
export async function getApprovedRequests(req, res) {
  respond.success(res, {
    data: await listApprovedRequests(req.user),
    message: 'Approved extra-hours requests loaded',
  })
}

export async function getApprovedRequestById(req, res) {
  respond.success(res, {
    data: await getApprovedRequest(req.user, req.params.id),
    message: 'Extra-hours request loaded',
  })
}

// Req 97: payment and deferred-charge history.
export async function getPayments(req, res) {
  respond.success(res, { data: await listPayments(req.user), message: 'Payment history loaded' })
}
