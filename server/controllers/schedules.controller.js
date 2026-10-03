import * as schedules from '../services/schedules.service.js'
import respond from '../utils/respond.js'

// Owner: Goda (reqs 31–34, 49). HTTP in, service call, standard response out.

// Reqs 31–33, 49: the logged-in student's own schedule.
export async function getMine(req, res) {
  respond.success(res, { data: await schedules.getMySchedule(req.user, req.query) })
}

// Req 31: a student's schedule for advisors, coordinators and administrators.
export async function getForStudent(req, res) {
  const data = await schedules.getStudentSchedule(req.user, req.params.studentId, req.query)
  respond.success(res, { data })
}

// Req 34: groups the student could swap into, with their weekly schedules.
export async function getSwapGroups(req, res) {
  respond.success(res, { data: await schedules.getSwapGroups(req.user, req.query) })
}
