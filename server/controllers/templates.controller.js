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

// Req 28
export async function create(req, res) {
  const template = await templates.createTemplate(req.body)
  respond.success(res, { data: template, message: 'Template created', status: 201 })
}
