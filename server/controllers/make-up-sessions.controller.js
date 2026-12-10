import * as makeUps from '../services/make-up-sessions.service.js'
import respond from '../utils/respond.js'

// Owner: Layal (Sprint 3, feature 2). HTTP in, service call, standard response out.

export async function listGroups(req, res) {
  respond.success(res, { data: await makeUps.listGroups() })
}

export async function freeTimes(req, res) {
  respond.success(res, { data: await makeUps.getFreeTimes(req.query) })
}

export async function freeRooms(req, res) {
  respond.success(res, { data: await makeUps.getFreeRooms(req.query) })
}

export async function list(req, res) {
  respond.success(res, { data: await makeUps.listSessions(req.user) })
}

export async function book(req, res) {
  const data = await makeUps.bookSession(req.user, req.body)
  const busy = data.clashCount
    ? `. ${data.clashCount} of ${data.totalStudents} students have a clash`
    : ''
  respond.success(res, { status: 201, data, message: `Make-up session booked${busy}` })
}

export async function cancel(req, res) {
  respond.success(res, {
    data: await makeUps.cancelSession(req.user, req.params.id, req.body),
    message: 'Make-up session cancelled',
  })
}
