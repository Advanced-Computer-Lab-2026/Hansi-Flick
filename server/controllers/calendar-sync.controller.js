import env from '../config/env.js'
import authenticate from '../middleware/authenticate.js'
import * as calendarSync from '../services/calendar-sync.service.js'
import respond from '../utils/respond.js'

// Owner: Goda (req 116). HTTP in, service call, standard response out.

export async function getStatus(req, res) {
  respond.success(res, { data: await calendarSync.getStatus(req.user) })
}

export async function connect(req, res) {
  respond.success(res, { data: calendarSync.getConnectUrl(req.user) })
}

// Google redirects the browser here, so it answers with a redirect back to the page
// (?connected=1 or ?error=<code>) instead of JSON.
export async function callback(req, res) {
  let user
  try {
    await authenticate(req, res, () => {})
    user = req.user
  } catch {
    user = null
  }
  const { error } = await calendarSync
    .completeConnection(user, req.query)
    .catch(() => ({ error: calendarSync.CALLBACK_ERRORS.FAILED }))
  const params = new URLSearchParams(error ? { error } : { connected: '1' })
  res.redirect(`${env.clientUrl}/calendar-sync?${params}`)
}

export async function sync(req, res) {
  respond.success(res, await calendarSync.syncCalendar(req.user))
}

export async function disconnect(req, res) {
  respond.success(res, await calendarSync.disconnectCalendar(req.user))
}
