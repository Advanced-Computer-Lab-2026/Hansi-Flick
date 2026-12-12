import * as autoScheduler from '../services/auto-scheduler.service.js'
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

// Req 76
export async function assign(req, res) {
  const { studentId, courseId } = req.params
  const { data, message } = await assignment.assignSlots(
    req.user,
    studentId,
    courseId,
    req.body,
    req.query,
  )
  respond.success(res, { data, message })
}

// Req 77
export async function change(req, res) {
  const { studentId, courseId, slotId } = req.params
  const { data, message } = await assignment.changeSlot(
    req.user,
    studentId,
    courseId,
    slotId,
    req.body,
    req.query,
  )
  respond.success(res, { data, message })
}

// Req 78
export async function remove(req, res) {
  const { studentId, courseId, slotId } = req.params
  const { data, message } = await assignment.removeSlot(
    req.user,
    studentId,
    courseId,
    slotId,
    req.query,
  )
  respond.success(res, { data, message })
}

export async function clear(req, res) {
  const { data, message } = await assignment.clearSlots(req.user, req.params.studentId, req.query)
  respond.success(res, { data, message })
}

// Sprint 3 feature 4: clash-free options scored against the student's preferences.
export async function autoOptions(req, res) {
  respond.success(res, {
    data: await autoScheduler.getAutoOptions(req.user, req.params.studentId, req.query),
  })
}

export async function autoAssign(req, res) {
  const { data, message } = await autoScheduler.applyAutoOption(
    req.user,
    req.params.studentId,
    req.body,
    req.query,
  )
  respond.success(res, { data, message })
}
