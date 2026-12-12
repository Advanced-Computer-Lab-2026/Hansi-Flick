import { getWhatIfOptions, runWhatIf } from '../services/academic-projection.service.js'
import { suggestPlans } from '../services/what-if-suggestions.service.js'
import respond from '../utils/respond.js'

// Owner: Mohy (MS3 What-if). Thin HTTP layer: every rule lives in
// academic-projection.service.js. Nothing is saved.

// POST /api/students/:id/what-if
export async function postWhatIf(req, res) {
  const data = await runWhatIf({ user: req.user, studentId: req.params.id, body: req.body })
  respond.success(res, { data, message: 'Projection ready' })
}

// GET /api/students/:id/what-if/options
export async function readWhatIfOptions(req, res) {
  const data = await getWhatIfOptions({ user: req.user, studentId: req.params.id })
  respond.success(res, { data })
}

// POST /api/students/:id/what-if/suggestions
export async function postWhatIfSuggestions(req, res) {
  const data = await suggestPlans({ user: req.user, studentId: req.params.id, body: req.body })
  respond.success(res, { data })
}
