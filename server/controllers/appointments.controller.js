import * as appointments from '../services/appointments.service.js'
import respond from '../utils/respond.js'

// Owner: Goda (Sprint 3, feature 3). HTTP in, service call, standard response out.

export async function getAvailability(req, res) {
  respond.success(res, { data: await appointments.getMyAvailability(req.user) })
}

export async function saveAvailability(req, res) {
  respond.success(res, {
    data: await appointments.saveMyAvailability(req.user, req.body),
    message: 'Meeting times saved',
  })
}

export async function listTimes(req, res) {
  respond.success(res, { data: await appointments.getBookableTimes(req.user) })
}

export async function book(req, res) {
  respond.success(res, {
    status: 201,
    data: await appointments.bookAppointment(req.user, req.body),
    message: 'Appointment booked',
  })
}

export async function list(req, res) {
  respond.success(res, { data: await appointments.listAppointments(req.user, req.query) })
}

export async function cancel(req, res) {
  respond.success(res, {
    data: await appointments.cancelAppointment(req.user, req.params.id, req.body),
    message: 'Appointment cancelled',
  })
}

export async function complete(req, res) {
  respond.success(res, {
    data: await appointments.completeAppointment(req.user, req.params.id, req.body),
    message: 'Meeting notes saved',
  })
}

export async function editNotes(req, res) {
  respond.success(res, {
    data: await appointments.editNotes(req.user, req.params.id, req.body),
    message: 'Meeting notes updated',
  })
}

export async function setActionItem(req, res) {
  respond.success(res, {
    data: await appointments.setActionItemDone(
      req.user,
      req.params.id,
      req.params.itemId,
      req.body,
    ),
  })
}
