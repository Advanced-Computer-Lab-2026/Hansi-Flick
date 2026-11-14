import * as service from '../services/offerings.service.js'
import respond from '../utils/respond.js'

export async function duplicate(req, res) {
  respond.success(res, {
    data: await service.duplicateOfferings(req.body),
    message: 'Offering duplication completed; review drafts before publishing',
  })
}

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
export async function update(req, res) {
  respond.success(res, {
    data: await service.updateOffering(req.params.id, req.body),
    message: 'Offering updated',
  })
}
export async function createGroup(req, res) {
  respond.success(res, {
    status: 201,
    data: await service.saveGroup(req.params.id, null, req.body),
    message: 'Group added',
  })
}
export async function updateGroup(req, res) {
  respond.success(res, {
    data: await service.saveGroup(req.params.id, req.params.groupId, req.body),
    message: 'Group updated',
  })
}
export async function removeGroup(req, res) {
  respond.success(res, {
    data: await service.deleteGroup(req.params.id, req.params.groupId),
    message: 'Group deleted',
  })
}
export async function remove(req, res) {
  await service.deleteOffering(req.params.id)
  respond.success(res, { message: 'Offering and its groups deleted' })
}
export async function publish(req, res) {
  respond.success(res, {
    data: await service.setPublication(req.params.id, req.body),
    message: 'Publication status updated',
  })
}
