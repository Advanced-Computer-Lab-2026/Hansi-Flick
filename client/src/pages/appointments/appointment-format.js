import {
  APPOINTMENT_STATUS,
  APPOINTMENT_STATUS_LABELS,
  APPOINTMENT_TOPIC_LABELS,
  formatTimeRange,
} from '@/constants'

// Owner: Goda (Sprint 3, feature 3). Display helpers shared by the appointment pages.

// Appointment times are Cairo times, as on the server (UNIVERSITY_TIME_ZONE there).
const UNIVERSITY_TIME_ZONE = 'Africa/Cairo'

export const STATUS_TONES = {
  [APPOINTMENT_STATUS.BOOKED]: 'info',
  [APPOINTMENT_STATUS.COMPLETED]: 'success',
  [APPOINTMENT_STATUS.CANCELLED]: 'neutral',
}

export const statusBadgeProps = (status) => ({
  label: APPOINTMENT_STATUS_LABELS[status] ?? status,
  tone: STATUS_TONES[status] ?? 'neutral',
})

export const topicLabel = (topic) => APPOINTMENT_TOPIC_LABELS[topic] ?? topic

// "YYYY-MM-DD" or a stored date (midnight UTC) -> "Sat 12 Dec 2026". The date is a
// calendar day, so it is shown in UTC to avoid shifting it a day.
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

export const formatSlot = (appointment) =>
  `${formatDay(appointment.date)}, ${formatTimeRange(appointment.startTime, appointment.endTime)}`

// Today in Cairo and the time now, as the server compares them.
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

export function hasStarted(appointment, now = cairoNow()) {
  const date = String(appointment.date).slice(0, 10)
  return date < now.date || (date === now.date && appointment.startTime <= now.time)
}

export const isUpcoming = (appointment, now) =>
  appointment.status === APPOINTMENT_STATUS.BOOKED && !hasStarted(appointment, now)

// Booked and upcoming first (soonest first), then everything else (latest first).
export function sortAppointments(list, now = cairoNow()) {
  const key = (a) => `${String(a.date).slice(0, 10)} ${a.startTime}`
  const upcoming = list
    .filter((a) => isUpcoming(a, now))
    .sort((a, b) => key(a).localeCompare(key(b)))
  const rest = list.filter((a) => !isUpcoming(a, now)).sort((a, b) => key(b).localeCompare(key(a)))
  return [...upcoming, ...rest]
}
