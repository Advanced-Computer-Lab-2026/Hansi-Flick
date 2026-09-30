import { SEASON_LABELS } from '../constants/index.js'
import { CourseOffering, ScheduleTemplate, StudentSchedule, Term } from '../models/index.js'
import { prepareNewTerm, prepareTermUpdate } from '../services/terms.service.js'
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

async function findTerm(id) {
  const term = await Term.findById(id)
  if (!term) throw new AppError(404, 'Term not found')
  return term
}

async function isIdentityLocked(termId) {
  const references = await Promise.all([
    CourseOffering.exists({ term: termId }),
    ScheduleTemplate.exists({ term: termId }),
    StudentSchedule.exists({ term: termId }),
  ])
  return references.some(Boolean)
}

export async function getTerm(req, res) {
  const term = await findTerm(req.params.id)
  respond.success(res, {
    data: { ...term.toJSON(), identityLocked: await isIdentityLocked(term._id) },
  })
}

export async function updateTerm(req, res) {
  const term = await findTerm(req.params.id)
  const values = prepareTermUpdate(req.body, term)
  const identityChanged = values.academicYear !== term.academicYear || values.season !== term.season
  if (identityChanged && (await isIdentityLocked(term._id))) {
    const message =
      'Academic year and season cannot change because offerings or schedules use this term'
    throw new AppError(
      409,
      message,
      ['academicYear', 'season'].map((field) => ({ field, message })),
    )
  }
  term.set(values)
  await term.validate()
  if (
    identityChanged &&
    (await Term.exists({
      _id: { $ne: term._id },
      academicYear: values.academicYear,
      season: values.season,
    }))
  ) {
    const message = `${SEASON_LABELS[values.season]} ${values.academicYear} already exists`
    throw new AppError(409, message, [{ field: 'academicYear', message }])
  }
  await term.save()
  respond.success(res, { data: term, message: 'Term updated' })
}
