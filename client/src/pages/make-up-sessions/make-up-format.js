import {
  MAKE_UP_SESSION_STATUS,
  SEASON_LABELS,
  SLOT_TYPE_LABELS,
  formatTimeRange,
} from '@/constants'

// Owner: Layal (Sprint 3, feature 2). Display helpers shared by the make-up pages.

// Session times are Cairo times, as on the server.
const UNIVERSITY_TIME_ZONE = 'Africa/Cairo'

// Today in Cairo and the time now: { date: 'YYYY-MM-DD', time: 'HH:mm' }.
export function cairoNow(now = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: UNIVERSITY_TIME_ZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(now)
      .map((part) => [part.type, part.value]),
  )
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`,
  }
}

// "YYYY-MM-DD" -> "YYYY-MM-DD" `days` later.
export function addDays(iso, days) {
  const date = new Date(`${iso}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

// "YYYY-MM-DD" or a stored date (midnight UTC) -> "Sun 13 Dec 2026". A calendar day,
// so it is shown in UTC to avoid shifting it a day.
export function formatDay(value, { year = true } = {}) {
  if (!value) return '—'
  const iso = String(value).slice(0, 10)
  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...(year && { year: 'numeric' }),
    timeZone: 'UTC',
  }).format(new Date(`${iso}T00:00:00Z`))
}

export const termLabel = (term) =>
  term ? `${SEASON_LABELS[term.season]} ${term.academicYear}` : ''

// "Lecture 1", "Tutorial 4"
export const groupLabel = (slot) =>
  slot ? `${SLOT_TYPE_LABELS[slot.slotType] ?? slot.slotType} ${slot.groupNumber}` : ''

export const sessionTime = (session) => formatTimeRange(session.startTime, session.endTime)

export const hasStarted = (session, now = cairoNow()) => {
  const date = String(session.date).slice(0, 10)
  return date < now.date || (date === now.date && session.startTime <= now.time)
}

// What a session's status means to the reader: a scheduled one that has started has
// been held.
export function displayStatus(session, now = cairoNow()) {
  if (session.status === MAKE_UP_SESSION_STATUS.CANCELLED) {
    return { key: 'cancelled', label: 'Cancelled', tone: 'neutral' }
  }
  if (hasStarted(session, now)) return { key: 'held', label: 'Held', tone: 'success' }
  return { key: 'upcoming', label: 'Upcoming', tone: 'info' }
}

export const STATUS_FILTER_OPTIONS = [
  { value: 'upcoming', label: 'Upcoming' },
  { value: 'held', label: 'Held' },
  { value: 'cancelled', label: 'Cancelled' },
]

// Upcoming first (soonest first), then the rest (most recent first).
export function sortSessions(sessions, now = cairoNow()) {
  const key = (s) => `${String(s.date).slice(0, 10)} ${s.startTime}`
  const upcoming = sessions.filter((s) => displayStatus(s, now).key === 'upcoming')
  const rest = sessions.filter((s) => displayStatus(s, now).key !== 'upcoming')
  return [
    ...upcoming.sort((a, b) => key(a).localeCompare(key(b))),
    ...rest.sort((a, b) => key(b).localeCompare(key(a))),
  ]
}
