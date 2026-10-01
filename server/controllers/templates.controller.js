import * as templates from '../services/templates.service.js'
import respond from '../utils/respond.js'

// Owner: Goda (reqs 28-30). HTTP in, service call, standard response out.

export async function getOptions(_req, res) {
  respond.success(res, { data: await templates.getTemplateOptions() })
}

export async function getOfferings(req, res) {
  respond.success(res, { data: await templates.getEligibleOfferings(req.query) })
}

export async function list(req, res) {
  respond.success(res, { data: await templates.listTemplates(req.query) })
}

export async function getOne(req, res) {
  respond.success(res, { data: await templates.getTemplate(req.params.id) })
}

// Req 28
export async function create(req, res) {
  const template = await templates.createTemplate(req.body)
  respond.success(res, { data: template, message: 'Template created', status: 201 })
}

// Req 29
export async function update(req, res) {
  const data = await templates.updateTemplate(req.params.id, req.body, req.user)
  respond.success(res, { data, message: 'Template updated' })
}

// Req 30
export async function getAssignableStudents(req, res) {
  respond.success(res, { data: await templates.getAssignableStudents(req.params.id) })
}

export async function assignStudents(req, res) {
  const { message, ...data } = await templates.assignStudents(req.params.id, req.body, req.user)
  respond.success(res, { data, message })
}
