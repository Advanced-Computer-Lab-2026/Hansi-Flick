import { MESSAGES as DRAFT_MESSAGES } from '../services/draft-schedule.service.js'
import { getEligibleCourses } from '../services/eligible-courses.service.js'
import AppError from '../utils/app-error.js'
import respond from '../utils/respond.js'

// Owner: Mohy (req 70). Thin HTTP layer: every rule lives in the service. Read-only.

function termFrom(value) {
  if (value === undefined || value === null || value === '') return undefined
  if (typeof value !== 'string') throw new AppError(400, DRAFT_MESSAGES.INVALID_TERM)
  return value
}

// GET /api/students/:id/eligible-courses?term=
export async function readEligibleCourses(req, res) {
  const result = await getEligibleCourses({
    studentId: req.params.id,
    termId: termFrom(req.query?.term),
  })
  respond.success(res, { data: result })
}
