import * as requests from '../services/my-slot-change-requests.service.js'
import respond from '../utils/respond.js'

export async function listMine(req, res) {
  return respond.success(res, {
    data: await requests.getMySlotChangeRequests(req.user),
  })
}

export async function submit(req, res) {
  const data = await requests.submitSlotChangeRequest(req.user, req.body)
  return respond.success(res, {
    data,
    message: 'Slot-change request submitted',
    status: 201,
  })
}

export async function withdraw(req, res) {
  const data = await requests.withdrawSlotChangeRequest(req.user, req.params.requestId)
  return respond.success(res, {
    data,
    message: 'Slot-change request withdrawn',
  })
}
