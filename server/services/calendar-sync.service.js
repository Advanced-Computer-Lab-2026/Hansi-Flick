import crypto from 'node:crypto'
import jwt from 'jsonwebtoken'
import env from '../config/env.js'
import { CALENDAR_PROVIDERS, SCHEDULE_STATUS, STUDENT_ROLES } from '../constants/index.js'
import { CalendarConnection, Term } from '../models/index.js'
import AppError from '../utils/app-error.js'
import { buildCalendarEvents } from './calendar-events.js'
import { loadSchedule, termSummary } from './schedules.service.js'

// Owner: Goda (req 116). Connect a student's Google Calendar with OAuth and sync their
// processed schedule into it. The platform never asks for or stores the calendar
// password: Google's own sign-in page returns a refresh token, kept encrypted.

const GOOGLE = {
  authUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
  tokenUrl: 'https://oauth2.googleapis.com/token',
  revokeUrl: 'https://oauth2.googleapis.com/revoke',
  eventsUrl: 'https://www.googleapis.com/calendar/v3/calendars/primary/events',
}
const EVENTS_SCOPE = 'https://www.googleapis.com/auth/calendar.events'
const STATE_PURPOSE = 'calendar-sync'
const SYNC_LOCK_MS = 2 * 60 * 1000

export const isConfigured = () => Boolean(env.google.clientId && env.google.clientSecret)

// ---------------------------------------------------------------------------
// Refresh tokens are stored encrypted (AES-256-GCM, key derived from JWT_SECRET).
// ---------------------------------------------------------------------------

const tokenKey = () => crypto.createHash('sha256').update(`${env.jwtSecret}:calendar-sync`).digest()

export function encryptToken(token) {
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', tokenKey(), iv)
  const data = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()])
  return [iv, cipher.getAuthTag(), data].map((part) => part.toString('base64')).join('.')
}

export function decryptToken(stored) {
  const [iv, tag, data] = stored.split('.').map((part) => Buffer.from(part, 'base64'))
  const decipher = crypto.createDecipheriv('aes-256-gcm', tokenKey(), iv)
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8')
}

// ---------------------------------------------------------------------------
// Google OAuth and Calendar calls (plain fetch, no extra dependency)
// ---------------------------------------------------------------------------

async function tokenRequest(params) {
  const response = await fetch(GOOGLE.tokenUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.google.clientId,
      client_secret: env.google.clientSecret,
      ...params,
    }),
  })
  const body = await response.json().catch(() => ({}))
  return { ok: response.ok, body }
}

async function accessTokenFor(connection) {
  const { ok, body } = await tokenRequest({
    grant_type: 'refresh_token',
    refresh_token: decryptToken(connection.refreshToken),
  })
  if (ok) return body.access_token
  if (body.error === 'invalid_grant') {
    // The student removed access in their Google account: forget the link.
    await CalendarConnection.deleteOne({ _id: connection._id })
    throw new AppError(
      409,
      'Google Calendar access was removed from your Google account. Connect it again',
    )
  }
  throw new AppError(502, 'Google Calendar could not be reached. Try again')
}

async function insertEvent(accessToken, event) {
  // eslint-disable-next-line no-unused-vars
  const { preview, ...body } = event
  const response = await fetch(GOOGLE.eventsUrl, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!response.ok) throw new AppError(502, 'Google Calendar did not accept the events. Try again')
  return (await response.json()).id
}

// Deleting an event that is already gone (the student deleted it) is fine.
async function deleteEvent(accessToken, eventId) {
  const response = await fetch(`${GOOGLE.eventsUrl}/${encodeURIComponent(eventId)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` },
  })
  if (!response.ok && response.status !== 404 && response.status !== 410) {
    throw new AppError(502, 'Google Calendar did not remove the old events. Try again')
  }
}

async function deleteEvents(accessToken, eventIds) {
  for (const eventId of eventIds) await deleteEvent(accessToken, eventId)
}

// The email inside Google's ID token. It comes straight from Google's token endpoint
// over HTTPS, so it is read without verifying the signature again.
function emailFromIdToken(idToken) {
  try {
    return JSON.parse(Buffer.from(idToken.split('.')[1], 'base64url').toString()).email
  } catch {
    return undefined
  }
}

// ---------------------------------------------------------------------------
// Page data
// ---------------------------------------------------------------------------

async function scheduleToSync(student) {
  const term = await Term.findCurrent()
  if (!term)
    return { term: null, schedule: null, events: [], blockedReason: 'No term is set up yet' }
  const schedule = await loadSchedule(student._id, term._id)
  if (!schedule || schedule.status !== SCHEDULE_STATUS.PROCESSED) {
    return {
      term,
      schedule,
      events: [],
      blockedReason: "Your schedule for this term isn't processed yet, so there's nothing to sync",
    }
  }
  const events = buildCalendarEvents(schedule, term)
  return {
    term,
    schedule,
    events,
    blockedReason: events.length
      ? null
      : 'Your processed schedule has no class meetings in the teaching period',
  }
}

export async function getStatus(student) {
  const [connection, { term, events, blockedReason }] = await Promise.all([
    CalendarConnection.findOne({ student: student._id }).lean(),
    scheduleToSync(student),
  ])
  return {
    configured: isConfigured(),
    provider: CALENDAR_PROVIDERS.GOOGLE,
    term: term
      ? { ...termSummary(term), teachingStart: term.teachingStart, teachingEnd: term.teachingEnd }
      : null,
    connection: connection && {
      accountEmail: connection.accountEmail ?? null,
      connectedAt: connection.connectedAt,
      lastSyncedAt: connection.lastSyncedAt ?? null,
      syncedEventCount: connection.syncedEventIds.length,
      syncedThisTerm: Boolean(term && String(connection.syncedTerm) === String(term._id)),
    },
    canSync: Boolean(connection) && !blockedReason,
    blockedReason: connection ? blockedReason : 'Connect your Google Calendar first',
    events: events.map((event) => event.preview),
  }
}

// ---------------------------------------------------------------------------
// Connect (OAuth)
// ---------------------------------------------------------------------------

function requireConfigured() {
  if (!isConfigured()) {
    throw new AppError(503, 'Calendar sync is not set up on this server yet')
  }
}

// The Google sign-in address. `state` is signed and names the student, so the
// callback only links the calendar to the student who started the connection.
export function getConnectUrl(student) {
  requireConfigured()
  const state = jwt.sign({ sub: String(student._id), purpose: STATE_PURPOSE }, env.jwtSecret, {
    expiresIn: '10m',
  })
  const params = new URLSearchParams({
    client_id: env.google.clientId,
    redirect_uri: env.google.redirectUri,
    response_type: 'code',
    scope: `openid email ${EVENTS_SCOPE}`,
    access_type: 'offline',
    prompt: 'consent',
    include_granted_scopes: 'true',
    state,
  })
  return { url: `${GOOGLE.authUrl}?${params}` }
}

// Why a callback failed, as a short code the page turns into a message.
export const CALLBACK_ERRORS = Object.freeze({
  DENIED: 'denied',
  SESSION: 'session',
  SCOPE: 'scope',
  FAILED: 'failed',
})

// Google sends the student back here. `user` is the logged-in student (or null).
// Returns { error } with a CALLBACK_ERRORS code, or {} when the calendar is linked.
export async function completeConnection(user, { code, state, error }) {
  if (error) return { error: CALLBACK_ERRORS.DENIED }
  let payload
  try {
    payload = jwt.verify(String(state ?? ''), env.jwtSecret)
  } catch {
    return { error: CALLBACK_ERRORS.SESSION }
  }
  if (
    payload.purpose !== STATE_PURPOSE ||
    !user ||
    String(user._id) !== payload.sub ||
    !STUDENT_ROLES.includes(user.role)
  ) {
    return { error: CALLBACK_ERRORS.SESSION }
  }
  if (!code || !isConfigured()) return { error: CALLBACK_ERRORS.FAILED }

  const { ok, body } = await tokenRequest({
    grant_type: 'authorization_code',
    code: String(code),
    redirect_uri: env.google.redirectUri,
  })
  if (!ok || !body.refresh_token) return { error: CALLBACK_ERRORS.FAILED }
  if (
    !String(body.scope ?? '')
      .split(' ')
      .includes(EVENTS_SCOPE)
  ) {
    // The student unticked calendar access on Google's screen.
    await fetch(`${GOOGLE.revokeUrl}?token=${encodeURIComponent(body.refresh_token)}`, {
      method: 'POST',
    }).catch(() => {})
    return { error: CALLBACK_ERRORS.SCOPE }
  }

  // Reconnecting replaces the old link; events from the old one are removed first.
  const previous = await CalendarConnection.findOne({ student: user._id }).select('+refreshToken')
  if (previous?.syncedEventIds.length) {
    const previousToken = await accessTokenFor(previous).catch(() => null)
    if (previousToken) await deleteEvents(previousToken, previous.syncedEventIds).catch(() => {})
  }
  await CalendarConnection.findOneAndUpdate(
    { student: user._id },
    {
      $set: {
        provider: CALENDAR_PROVIDERS.GOOGLE,
        accountEmail: emailFromIdToken(body.id_token),
        refreshToken: encryptToken(body.refresh_token),
        connectedAt: new Date(),
        syncedEventIds: [],
      },
      $unset: { syncedTerm: 1, lastSyncedAt: 1, syncLockedUntil: 1 },
    },
    { upsert: true, runValidators: true },
  )
  return {}
}

// ---------------------------------------------------------------------------
// Sync and disconnect
// ---------------------------------------------------------------------------

// Replaces the events from the last sync with the current processed schedule.
export async function syncCalendar(student) {
  requireConfigured()
  const connection = await CalendarConnection.findOne({ student: student._id })
  if (!connection) throw new AppError(409, 'Connect your Google Calendar first')
  const { term, events, blockedReason } = await scheduleToSync(student)
  if (blockedReason) throw new AppError(409, blockedReason)

  // One sync at a time per student, so two clicks can't both add the events.
  const now = new Date()
  const locked = await CalendarConnection.findOneAndUpdate(
    {
      _id: connection._id,
      $or: [{ syncLockedUntil: { $exists: false } }, { syncLockedUntil: { $lt: now } }],
    },
    { $set: { syncLockedUntil: new Date(now.getTime() + SYNC_LOCK_MS) } },
    { returnDocument: 'after' },
  ).select('+refreshToken')
  if (!locked) throw new AppError(409, 'A sync is already running. Try again in a moment')

  try {
    const accessToken = await accessTokenFor(locked)
    await deleteEvents(accessToken, locked.syncedEventIds)
    // The old events are gone now; record that before adding the new ones.
    await CalendarConnection.updateOne({ _id: locked._id }, { $set: { syncedEventIds: [] } })

    const created = []
    try {
      for (const event of events) created.push(await insertEvent(accessToken, event))
    } catch (error) {
      await deleteEvents(accessToken, created).catch(() => {})
      throw error
    }
    const lastSyncedAt = new Date()
    await CalendarConnection.updateOne(
      { _id: locked._id },
      { $set: { syncedEventIds: created, syncedTerm: term._id, lastSyncedAt } },
    )
    return {
      data: { syncedEventCount: created.length, lastSyncedAt },
      message: `${created.length} weekly ${created.length === 1 ? 'event' : 'events'} added to your Google Calendar`,
    }
  } finally {
    await CalendarConnection.updateOne({ _id: locked._id }, { $unset: { syncLockedUntil: 1 } })
  }
}

// Removes the synced events (when Google can still be reached), revokes access and
// forgets the link. The link is forgotten even if Google can't be reached.
export async function disconnectCalendar(student) {
  const connection = await CalendarConnection.findOne({ student: student._id }).select(
    '+refreshToken',
  )
  if (!connection) throw new AppError(404, 'No calendar is connected')
  let removedEvents = 0
  if (isConfigured()) {
    try {
      const accessToken = await accessTokenFor(connection)
      await deleteEvents(accessToken, connection.syncedEventIds)
      removedEvents = connection.syncedEventIds.length
      await fetch(`${GOOGLE.revokeUrl}?token=${encodeURIComponent(accessToken)}`, {
        method: 'POST',
      }).catch(() => {})
    } catch {
      // Google unreachable or access already removed: still disconnect here.
    }
  }
  await CalendarConnection.deleteOne({ _id: connection._id })
  return {
    data: { removedEvents },
    message: removedEvents
      ? `Google Calendar disconnected and ${removedEvents} synced events removed`
      : 'Google Calendar disconnected',
  }
}
