import * as service from '../services/offerings.service.js'
import respond from '../utils/respond.js'

export async function create(req, res) {
  respond.success(res, {
    status: 201,
    data: await service.createOffering(req.body),
    message: 'Offering created',
  })
}
