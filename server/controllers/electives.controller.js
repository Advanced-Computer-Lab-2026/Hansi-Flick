import * as service from '../services/electives.service.js'
import respond from '../utils/respond.js'

// Owner: Goda. Electives for normal students in semesters 9-10.

export async function getMine(req, res) {
  respond.success(res, { data: await service.getMyElectives(req.user, req.query) })
}

export async function saveMine(req, res) {
  respond.success(res, {
    data: await service.saveMyElectives(req.user, req.body, req.query),
    message: 'Elective ranking saved',
  })
}

export async function getOverview(req, res) {
  respond.success(res, { data: await service.getElectivesOverview(req.query) })
}

export async function assign(req, res) {
  const result = await service.assignElectives(req.body ?? {})
  respond.success(res, { data: result, message: result.message })
}
