import {
  listBuilderStudents,
  readBuilder,
  saveBuilder,
} from '../services/schedule-builder.service.js'
import respond from '../utils/respond.js'

export async function read(req, res) {
  const data = await readBuilder(req.user, req.params.studentId, req.query.term)
  respond.success(res, { data })
}

export async function list(req, res) {
  respond.success(res, { data: await listBuilderStudents(req.user) })
}

export async function save(req, res) {
  const data = await saveBuilder(req.user, req.params.studentId, req.body)
  respond.success(res, { data, message: 'Draft schedule saved' })
}
