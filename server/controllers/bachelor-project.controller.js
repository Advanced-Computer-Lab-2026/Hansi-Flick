import {
  getBachelorProject,
  removeBachelorProject,
  saveBachelorProject,
} from '../services/bachelor-project.service.js'
import { SEASON_LABELS } from '../constants/index.js'
import respond from '../utils/respond.js'

// Owner: Mohy (req 60). Every rule is in services/bachelor-project.service.js.
// ?term=<id> picks the draft's term; the current term by default (as in req 58).

export async function readBachelorProject(req, res) {
  const data = await getBachelorProject(req.params.id, req.query.term)
  respond.success(res, { data })
}

export async function postBachelorProject(req, res) {
  const { created, requestReference, state } = await saveBachelorProject(
    req.params.id,
    req.query.term,
    req.body,
    req.user,
  )
  const season = SEASON_LABELS[state.bachelorProject.season]
  const message = [
    created ? `Bachelor project added for ${season}` : `Bachelor project updated for ${season}`,
    requestReference && `extra-hours request ${requestReference} sent for approval`,
  ]
    .filter(Boolean)
    .join('; ')
  respond.success(res, { data: state, message, status: created ? 201 : 200 })
}

export async function deleteBachelorProject(req, res) {
  const data = await removeBachelorProject(req.params.id, req.query.term)
  respond.success(res, { data, message: 'Bachelor project removed' })
}
