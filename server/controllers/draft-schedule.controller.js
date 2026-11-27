import {
  createDraftSchedule,
  getDraftSchedule,
  MESSAGES,
} from '../services/draft-schedule.service.js'
import AppError from '../utils/app-error.js'
import respond from '../utils/respond.js'

// Owner: Mohy (req 62). Thin HTTP layer: every rule lives in the service.
//
// Only `term` is read from the request. Anything else a client sends (status,
// entries, createdBy, student, version, bachelorProject, now, ...) is ignored: the
// draft's status, empty entries and creator are set by the server, and the clock the
// term checks use is always the server's own.
function termFrom(value) {
  if (value === undefined || value === null || value === '') return undefined
  if (typeof value !== 'string') throw new AppError(400, MESSAGES.INVALID_TERM)
  return value
}

// POST /api/students/:id/draft-schedule  body: { term? }
export async function createDraft(req, res) {
  const result = await createDraftSchedule({
    user: req.user,
    studentId: req.params.id,
    termId: termFrom(req.body?.term),
  })
  respond.success(res, { data: result, message: MESSAGES.CREATED, status: 201 })
}

// GET /api/students/:id/draft-schedule?term=
export async function readDraft(req, res) {
  const result = await getDraftSchedule({
    user: req.user,
    studentId: req.params.id,
    termId: termFrom(req.query?.term),
  })
  respond.success(res, { data: result })
}
