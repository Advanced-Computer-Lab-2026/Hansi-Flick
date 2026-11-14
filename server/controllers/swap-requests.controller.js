import * as swaps from '../services/swap-requests.service.js'
import respond from '../utils/respond.js'

// Owner: Goda (reqs 35-39). HTTP in, service call, standard response out.

// Req 35
export async function submit(req, res) {
  respond.success(res, {
    status: 201,
    data: await swaps.submitRequest(req.user, req.body),
    message: 'Swap request submitted',
  })
}

// Req 36
export async function listOpen(req, res) {
  respond.success(res, { data: await swaps.listOpenForMe(req.user, req.query) })
}

// Req 37
export async function complete(req, res) {
  const data = await swaps.completeRequest(req.user, req.params.id)
  respond.success(res, { data, message: `Swap completed. You are now in group ${data.newGroup}` })
}

// Req 38
export async function listMine(req, res) {
  respond.success(res, { data: await swaps.listMine(req.user) })
}

// Req 39
export async function withdraw(req, res) {
  respond.success(res, {
    data: await swaps.withdrawRequest(req.user, req.params.id),
    message: 'Swap request withdrawn',
  })
}
