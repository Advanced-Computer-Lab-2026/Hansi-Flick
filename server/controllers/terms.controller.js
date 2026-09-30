import { SEASON_LABELS } from '../constants/index.js'
import { Term } from '../models/index.js'
import { prepareNewTerm } from '../services/terms.service.js'
import AppError from '../utils/app-error.js'
import respond from '../utils/respond.js'

export async function listTerms(_req, res) {
  const terms = await Term.find().sort({ termStart: -1, _id: -1 })
  respond.success(res, { data: terms })
}

export async function createTerm(req, res) {
  const values = prepareNewTerm(req.body)
  const term = new Term(values)
  await term.validate()
  if (await Term.exists({ academicYear: values.academicYear, season: values.season })) {
    const message = `${SEASON_LABELS[values.season]} ${values.academicYear} already exists`
    throw new AppError(409, message, [{ field: 'academicYear', message }])
  }
  // The database's unique index also protects concurrent duplicate submissions.
  await term.save()
  respond.success(res, { status: 201, data: term, message: 'Term created' })
}
