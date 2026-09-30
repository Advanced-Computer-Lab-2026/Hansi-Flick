import { SEASONS } from '../constants/index.js'
import AppError from '../utils/app-error.js'

const TIME_ZONE = 'Africa/Cairo'
const DAY_MS = 86400000
const DATE_FIELDS = ['termStart', 'termEnd', 'teachingStart', 'teachingEnd']
const DEADLINE_FIELDS = ['advisingDeadline', 'swapDeadline']
const ALLOWED_FIELDS = ['academicYear', 'season', ...DATE_FIELDS, ...DEADLINE_FIELDS]
const cairoFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})

function cairoParts(timestamp) {
  return Object.fromEntries(
    cairoFormatter.formatToParts(timestamp).map(({ type, value }) => [type, value]),
  )
}

function cairoDate(timestamp) {
  const { year, month, day } = cairoParts(timestamp)
  return `${year}-${month}-${day}`
}

function invalid(field, message) {
  throw new AppError(400, 'Check the term details', [{ field, message }])
}

function parseDate(value, field) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    invalid(field, 'Enter a date in YYYY-MM-DD format')
  }
  const timestamp = Date.parse(`${value}T00:00:00Z`)
  if (
    !Number.isFinite(timestamp) ||
    Number(value.slice(0, 4)) < 1000 ||
    Number(value.slice(0, 4)) > 9998 ||
    new Date(timestamp).toISOString().slice(0, 10) !== value
  ) {
    invalid(field, 'Enter a valid calendar date')
  }
  return timestamp
}

// Find the first instant in a Cairo day, including spring DST days on which
// local midnight is skipped. This never depends on the server's local timezone.
function startOfCairoDay(date, nominalTimestamp) {
  let low = nominalTimestamp - 2 * DAY_MS
  let high = nominalTimestamp + 2 * DAY_MS
  while (low < high) {
    const middle = Math.floor((low + high) / 2)
    if (cairoDate(middle) < date) low = middle + 1
    else high = middle
  }
  return low
}

function calendarBoundary(value, field, endOfDay) {
  const nominal = parseDate(value, field)
  if (!endOfDay) return new Date(startOfCairoDay(value, nominal))
  const nextDay = nominal + DAY_MS
  const nextDate = new Date(nextDay).toISOString().slice(0, 10)
  return new Date(startOfCairoDay(nextDate, nextDay) - 1)
}

// API deadlines are Cairo wall times. Reject skipped/repeated DST times rather
// than silently storing a different time or choosing one of two possible times.
function parseDeadline(value, field) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) {
    invalid(field, 'Enter a Cairo date and time in YYYY-MM-DDTHH:mm format')
  }
  const nominalDay = parseDate(value.slice(0, 10), field)
  const hour = Number(value.slice(11, 13))
  const minute = Number(value.slice(14, 16))
  if (hour > 23 || minute > 59) invalid(field, 'Enter a valid time')
  const nominal = nominalDay + hour * 3600000 + minute * 60000
  const candidates = new Set()
  for (const shift of [-DAY_MS, 0, DAY_MS]) {
    const sample = nominal + shift
    const p = cairoParts(sample)
    const localAsUtc = Date.parse(
      `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}Z`,
    )
    const candidate = nominal - (localAsUtc - sample)
    const actual = cairoParts(candidate)
    if (`${cairoDate(candidate)}T${actual.hour}:${actual.minute}` === value)
      candidates.add(candidate)
  }
  if (candidates.size !== 1) {
    invalid(field, 'This Cairo time is skipped or repeated by daylight saving. Choose another time')
  }
  return new Date([...candidates][0])
}

export function prepareNewTerm(body, now = new Date()) {
  return prepareTerm(body, null, now)
}

export function prepareTermUpdate(body, existing, now = new Date()) {
  return prepareTerm(body, existing, now)
}

function prepareTerm(body, existing, now) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new AppError(400, 'Send a term object')
  }
  const unknown = Object.keys(body).filter((field) => !ALLOWED_FIELDS.includes(field))
  if (unknown.length) {
    throw new AppError(
      400,
      'Only term form fields may be supplied',
      unknown.map((field) => ({ field, message: 'This field cannot be supplied' })),
    )
  }
  const inputYear = Object.hasOwn(body, 'academicYear') ? body.academicYear : existing?.academicYear
  const season = Object.hasOwn(body, 'season') ? body.season : existing?.season
  const academicYear = typeof inputYear === 'string' ? inputYear.trim() : ''
  if (!/^\d{4}\/\d{4}$/.test(academicYear)) invalid('academicYear', 'Use the format 2026/2027')
  if (!Object.values(SEASONS).includes(season)) invalid('season', 'Choose a season')
  const values = { academicYear, season }
  const [firstYear, lastYear] = academicYear.split('/')
  const earliestDate = `${firstYear}-01-01`
  const latestDate = `${lastYear}-12-31`
  for (const field of DATE_FIELDS) {
    const unchanged = existing && !Object.hasOwn(body, field)
    const date = unchanged ? cairoDate(existing[field]) : body[field]
    values[field] = unchanged
      ? existing[field]
      : calendarBoundary(date, field, field.endsWith('End'))
    // Compare Cairo calendar dates, not their UTC boundaries.
    if (date < earliestDate || date > latestDate) {
      invalid(field, `Date must be between 1 January ${firstYear} and 31 December ${lastYear}`)
    }
  }
  // End dates include the whole day, so compare Cairo calendar dates rather
  // than timestamps to reject a start and end on the same day.
  for (const [start, end, message] of [
    ['termStart', 'termEnd', 'Term end must be after the term start date'],
    ['teachingStart', 'teachingEnd', 'Teaching end must be after the teaching start date'],
  ]) {
    if (cairoDate(values[start]) >= cairoDate(values[end])) invalid(end, message)
  }
  // Older seeded terms may store an end date at midnight. The agreed limit
  // still includes that entire Cairo day without rewriting the saved date.
  const deadlineLimit = calendarBoundary(cairoDate(values.termEnd), 'termEnd', true)
  for (const field of DEADLINE_FIELDS) {
    values[field] =
      existing && !Object.hasOwn(body, field) ? existing[field] : parseDeadline(body[field], field)
    const changed = !existing || Number(values[field]) !== Number(existing[field])
    if (changed && values[field] <= now)
      invalid(field, 'Choose a deadline in the future (Cairo time)')
    if (values[field] > deadlineLimit) {
      invalid(field, 'Deadline must be on or before the term end date (Cairo time)')
    }
  }
  return values
}
