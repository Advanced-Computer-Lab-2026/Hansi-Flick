import { SLOT_CHANGE_STATUS } from '../constants/index.js'
import * as review from '../services/slot-change-review.service.js'
import respond from '../utils/respond.js'

// Owner: Goda (reqs 47, 48). HTTP in, service call, standard response out.

// Req 47
export async function getReview(req, res) {
  respond.success(res, { data: await review.getReview(req.user, req.params.id) })
}

// Req 48
export async function decide(req, res) {
  const data = await review.decide(req.user, req.params.id, req.body)
  respond.success(res, {
    data,
    message:
      data.request.status === SLOT_CHANGE_STATUS.APPROVED ? 'Request approved' : 'Request rejected',
  })
}
