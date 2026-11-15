import {
  MESSAGES,
  getMandatoryCourses,
  saveMandatoryCourses,
} from '../services/mandatory-courses.service.js'
import AppError from '../utils/app-error.js'
import respond from '../utils/respond.js'

// Owner: Mohy (req 63). Thin HTTP layer: every rule lives in the service.
//
// Only `term` and `courses` are read from the request. Anything else a client sends
// (isMandatory, offering, slots, status, allowance, ...) is ignored: the server builds
// every mandatory entry itself.
function termFrom(value) {
  if (value === undefined || value === null || value === '') return undefined
  if (typeof value !== 'string') throw new AppError(400, MESSAGES.INVALID_TERM)
  return value
}

// GET /api/students/:id/mandatory-courses?term=
export async function readMandatoryCourses(req, res) {
  const result = await getMandatoryCourses({
    user: req.user,
    studentId: req.params.id,
    termId: termFrom(req.query?.term),
  })
  respond.success(res, { data: result })
}

// PUT /api/students/:id/draft-schedule/mandatory-courses  body: { term?, courses: [id] }
export async function updateMandatoryCourses(req, res) {
  const body = req.body
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new AppError(400, MESSAGES.INVALID_BODY)
  }
  const result = await saveMandatoryCourses({
    user: req.user,
    studentId: req.params.id,
    termId: termFrom(body.term),
    courseIds: body.courses,
  })
  respond.success(res, { data: result, message: MESSAGES.SAVED })
}
