import * as service from '../services/offerings.service.js'
import respond from '../utils/respond.js'

export async function list(req, res) {
  respond.success(res, { data: await service.listOfferings(req.query.term) })
}
export async function getOne(req, res) {
  respond.success(res, { data: await service.getOffering(req.params.id) })
}
export async function create(req, res) {
  respond.success(res, {
    status: 201,
    data: await service.createOffering(req.body),
    message: 'Offering created',
  })
}
