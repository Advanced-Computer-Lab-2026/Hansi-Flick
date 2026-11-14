import * as assignment from '../services/slot-assignment.service.js'
import respond from '../utils/respond.js'

// Owner: Goda (reqs 75-78). HTTP in, service call, standard response out.

// The draft's courses and their assigned slots (the page's main table).
export async function getOverview(req, res) {
  respond.success(res, {
    data: await assignment.getOverview(req.user, req.params.studentId, req.query),
  })
}

// Req 75
export async function getCourseSlots(req, res) {
  const { studentId, courseId } = req.params
  respond.success(res, {
    data: await assignment.getCourseSlots(req.user, studentId, courseId, req.query),
  })
}
