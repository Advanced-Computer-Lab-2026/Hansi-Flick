import { readBuilder, saveBuilder } from '../services/schedule-builder.service.js'
import respond from '../utils/respond.js'

export async function read(req, res) {
  const data = await readBuilder(req.user, req.params.studentId, req.query.term)
  respond.success(res, { data })
}

export function save(req) {
  saveBuilder(req.user)
}
