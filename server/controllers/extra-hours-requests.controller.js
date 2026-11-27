import {
  createRequest,
  decideRequest,
  getRequest,
  getRequestOptions,
  listRequests,
  withdrawRequest,
} from '../services/extra-hours-requests.service.js'
import respond from '../utils/respond.js'

export async function getRequests(req, res) {
  respond.success(res, {
    data: await listRequests(req.user, req.query),
    message: 'Extra-hours requests loaded',
  })
}

export async function getOptions(req, res) {
  respond.success(res, {
    data: await getRequestOptions(req.user, req.query.student),
    message: 'Extra-hours options loaded',
  })
}

export async function getRequestById(req, res) {
  respond.success(res, {
    data: await getRequest(req.user, req.params.id),
    message: 'Extra-hours request loaded',
  })
}

export async function postRequest(req, res) {
  respond.success(res, {
    data: await createRequest(req.user, req.body),
    message: 'Extra-hours request submitted',
    status: 201,
  })
}

export async function patchDecision(req, res) {
  respond.success(res, {
    data: await decideRequest(req.user, req.params.id, req.body),
    message: 'Extra-hours request decided',
  })
}

export async function patchWithdraw(req, res) {
  respond.success(res, {
    data: await withdrawRequest(req.user, req.params.id, req.body?.note),
    message: 'Extra-hours request withdrawn',
  })
}
