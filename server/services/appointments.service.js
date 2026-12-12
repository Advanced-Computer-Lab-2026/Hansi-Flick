import mongoose from 'mongoose'
import {
  ACCOUNT_STATUS,
  APPOINTMENT_LENGTHS,
  APPOINTMENT_REMINDERS,
  APPOINTMENT_STATUS,
  APPOINTMENT_TOPICS,
  DAY_LABELS,
  DAYS,
  NOTIFICATION_TYPES,
  REFERENCE_PREFIXES,
  ROLES,
  TIME_PATTERN,
  UNIVERSITY_TIME_ZONE,
  formatTimeRange,
} from '../constants/index.js'
import { AdvisorAvailability, Appointment, Term, User } from '../models/index.js'
import AppError from '../utils/app-error.js'
import { nextReference } from '../utils/next-reference.js'
import {
  clashesAt,
  dayOfDate,
  getBusyTimes,
  isTeachingDay,
  isoDate,
  teachingDaysBetween,
  toDay,
} from './free-time.service.js'
import { notify } from './notification.service.js'

// Owner: Goda. Advising appointments (Sprint 3, feature 3).
//
// An Advisor sets weekly meeting windows, split into appointments of a fixed length.
// An advising student books one of those times with their own Advisor, on a teaching
// day of the current term. A time is offered only when the Advisor is free and the
// student has no class, make-up session or other appointment then (free-time
// service). The Advisor keeps private notes (any time, never shown to the student) and,
// once the meeting has started, marks it done with action items, which the
// student ticks off. Either side can cancel a booked appointment with a reason.

const { BOOKED, CANCELLED, COMPLETED } = APPOINTMENT_STATUS

// How far ahead students see and book times.
export const BOOKING_WINDOW_DAYS = 14
const MAX_ACTION_ITEMS = 10
const DAY_MS = 24 * 60 * 60 * 1000

const isId = (value) => mongoose.isValidObjectId(value)
const toMinutes = (time) => {
  const [hours, minutes] = time.split(':').map(Number)
  return hours * 60 + minutes
}
const toTime = (minutes) =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`

// Today's date and the time now in Cairo: { date: 'YYYY-MM-DD', time: 'HH:mm' }.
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

// Whether a dated time has already started.
const hasStarted = (date, startTime, now) =>
  date < now.date || (date === now.date && startTime <= now.time)

// ---------------------------------------------------------------------------
// Pure helpers (unit-tested)
// ---------------------------------------------------------------------------

// A window cut into back-to-back appointments; a leftover shorter than one is dropped.
export function splitWindow({ startTime, endTime }, length) {
  const times = []
  for (let start = toMinutes(startTime); start + length <= toMinutes(endTime); start += length) {
    times.push({ startTime: toTime(start), endTime: toTime(start + length) })
  }
  return times
}

// Checks and cleans an Advisor's meeting times. Throws 400 with field errors.
export function parseAvailability(body = {}) {
  const errors = []
  const fail = (field, message) => errors.push({ field, message })

  const appointmentLength = Number(body.appointmentLength)
  if (!APPOINTMENT_LENGTHS.includes(appointmentLength)) {
    fail('appointmentLength', `Choose one of ${APPOINTMENT_LENGTHS.join(', ')} minutes`)
  }
  const office = typeof body.office === 'string' ? body.office.trim() : ''
  if (!office) fail('office', 'Enter your office')
  if (office.length > 60) fail('office', 'Keep the office under 60 characters')

  const raw = Array.isArray(body.windows) ? body.windows : []
  if (raw.length === 0) fail('windows', 'Add at least one meeting window')
  if (raw.length > 20) fail('windows', 'Add at most 20 meeting windows')
  const windows = raw.map((window, index) => {
    const key = `windows.${index}`
    const day = window?.day
    const startTime = window?.startTime
    const endTime = window?.endTime
    if (!Object.values(DAYS).includes(day)) fail(`${key}.day`, 'Choose a day')
    if (!TIME_PATTERN.test(startTime ?? '')) fail(`${key}.startTime`, 'Enter a start time')
    if (!TIME_PATTERN.test(endTime ?? '')) fail(`${key}.endTime`, 'Enter an end time')
    else if (TIME_PATTERN.test(startTime ?? '') && endTime <= startTime) {
      fail(`${key}.endTime`, 'End time must be after start time')
    } else if (
      appointmentLength &&
      TIME_PATTERN.test(startTime ?? '') &&
      toMinutes(endTime) - toMinutes(startTime) < appointmentLength
    ) {
      fail(`${key}.endTime`, `The window must fit at least one ${appointmentLength}-minute meeting`)
    }
    return { day, startTime, endTime }
  })

  for (let i = 0; i < windows.length; i += 1) {
    for (let j = i + 1; j < windows.length; j += 1) {
      const a = windows[i]
      const b = windows[j]
      if (a.day === b.day && a.startTime < b.endTime && b.startTime < a.endTime) {
        fail(
          `windows.${j}.startTime`,
          `Overlaps your ${DAY_LABELS[a.day] ?? a.day} ${formatTimeRange(a.startTime, a.endTime)} window`,
        )
      }
    }
  }

  if (errors.length) throw new AppError(400, errors[0].message, errors)
  const order = Object.values(DAYS)
  windows.sort(
    (a, b) => order.indexOf(a.day) - order.indexOf(b.day) || a.startTime.localeCompare(b.startTime),
  )
  return { windows, appointmentLength, office }
}

// Whether a time overlaps one of the Advisor's held (booked or completed) meetings.
// Overlap, not the same start time: after the Advisor changes the meeting length or
// moves a window, new times no longer line up with older bookings.
export const overlapsHeld = (held, date, time) =>
  held.some((a) => a.date === date && a.startTime < time.endTime && time.startTime < a.endTime)

// Every meeting time on the given days, each marked available or with the reason it
// isn't: already started, the Advisor is booked, or the student is busy. `advisorHeld`
// is the Advisor's held meetings as { date: 'YYYY-MM-DD', startTime, endTime }.
export function buildTimes({ availability, days, advisorHeld, studentBusy, term, now }) {
  const times = []
  for (const day of days) {
    const date = isoDate(day)
    const weekday = dayOfDate(day)
    for (const window of availability.windows.filter((w) => w.day === weekday)) {
      for (const time of splitWindow(window, availability.appointmentLength)) {
        let reason = null
        if (hasStarted(date, time.startTime, now)) reason = 'Already passed'
        else if (overlapsHeld(advisorHeld, date, time)) reason = 'Booked'
        else {
          const clashes = clashesAt(studentBusy, { date, ...time }, term)
          if (clashes.length) reason = `You have ${clashes[0].label}`
        }
        times.push({ date, day: weekday, ...time, available: reason === null, reason })
      }
    }
  }
  return times
}

// ---------------------------------------------------------------------------
// Loading and access
// ---------------------------------------------------------------------------

async function currentTerm() {
  const term = await Term.findCurrent()
  if (!term) throw new AppError(409, 'There is no academic term yet')
  return term
}

// The advising student's assigned Advisor, or a clear refusal.
async function advisorOf(user) {
  const student = await User.findById(user._id).select('assignedAdvisor').lean()
  if (!student?.assignedAdvisor) {
    throw new AppError(409, "You don't have an assigned advisor yet")
  }
  const advisor = await User.findById(student.assignedAdvisor)
    .select('fullName email inAdvisingSystem accountStatus')
    .lean()
  if (!advisor || advisor.inAdvisingSystem === false) {
    throw new AppError(409, 'Your advisor is no longer in the advising system')
  }
  // A deactivated advisor can't log in (req 10), so they couldn't see the booking.
  if (advisor.accountStatus === ACCOUNT_STATUS.INACTIVE) {
    throw new AppError(
      409,
      "Your advisor's account is deactivated, so meetings can't be booked right now",
    )
  }
  return advisor
}

const populateAppointment = (query) =>
  query
    .populate('student', 'fullName studentId email')
    .populate('advisor', 'fullName email')
    .populate('history.by', 'fullName role')

async function loadOwnAppointment(user, id) {
  if (!isId(id)) throw new AppError(404, 'Appointment not found')
  const appointment = await Appointment.findById(id)
  const ownerField = user.role === ROLES.ADVISOR ? 'advisor' : 'student'
  if (!appointment || String(appointment[ownerField]) !== String(user._id)) {
    throw new AppError(404, 'Appointment not found')
  }
  return appointment
}

const describe = (appointment) =>
  `${DAY_LABELS[appointment.day]} ${isoDate(appointment.date)}, ${formatTimeRange(appointment.startTime, appointment.endTime)}`

const reloadAppointment = async (id, user) =>
  forViewer(user, await populateAppointment(Appointment.findById(id)).lean())

// What a user may see of an appointment: the notes are the Advisor's private record, and
// action items reach the student only once the meeting is marked done.
function forViewer(user, appointment) {
  if (!appointment || user?.role !== ROLES.ADVISING_STUDENT) return appointment
  const visible = { ...appointment }
  delete visible.notes
  if (visible.status !== COMPLETED) visible.actionItems = []
  return visible
}

// ---------------------------------------------------------------------------
// Advisor meeting times
// ---------------------------------------------------------------------------

export async function getMyAvailability(user) {
  return AdvisorAvailability.findOne({ advisor: user._id }).lean()
}

export async function saveMyAvailability(user, body) {
  const values = parseAvailability(body)
  const availability =
    (await AdvisorAvailability.findOne({ advisor: user._id })) ??
    new AdvisorAvailability({ advisor: user._id })
  availability.set(values)
  await availability.save()
  return availability.toObject()
}

// ---------------------------------------------------------------------------
// Student: open times and booking
// ---------------------------------------------------------------------------

// The student's Advisor and every meeting time from today for BOOKING_WINDOW_DAYS.
export async function getBookableTimes(user, { now = new Date() } = {}) {
  const advisor = await advisorOf(user)
  const term = await currentTerm()
  const availability = await AdvisorAvailability.findOne({ advisor: advisor._id }).lean()
  const base = {
    advisor,
    term: { _id: term._id, academicYear: term.academicYear, season: term.season },
  }
  if (!availability) return { ...base, availability: null, times: [] }

  const today = cairoNow(now)
  const last = isoDate(new Date(toDay(today.date).getTime() + (BOOKING_WINDOW_DAYS - 1) * DAY_MS))
  const days = teachingDaysBetween(today.date, last, term)
  const booked = await Appointment.find({
    advisor: advisor._id,
    status: { $in: [BOOKED, COMPLETED] },
    date: { $gte: toDay(today.date), $lte: toDay(last) },
  })
    .select('date startTime endTime')
    .lean()
  const busy = await getBusyTimes([user._id], term)

  const times = buildTimes({
    availability,
    days,
    advisorHeld: booked.map((a) => ({ ...a, date: isoDate(a.date) })),
    studentBusy: busy.get(String(user._id)) ?? [],
    term,
    now: today,
  })
  return {
    ...base,
    availability: {
      office: availability.office,
      appointmentLength: availability.appointmentLength,
    },
    times,
  }
}

export async function bookAppointment(user, body = {}, { now = new Date() } = {}) {
  const { date, startTime, topic } = body
  const studentNote = typeof body.studentNote === 'string' ? body.studentNote.trim() : ''
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new AppError(400, 'Choose a date')
  }
  if (!TIME_PATTERN.test(startTime ?? '')) throw new AppError(400, 'Choose a time')
  if (!Object.values(APPOINTMENT_TOPICS).includes(topic)) throw new AppError(400, 'Choose a topic')
  if (studentNote.length > 1000) throw new AppError(400, 'Keep the note under 1000 characters')

  const advisor = await advisorOf(user)
  const term = await currentTerm()
  const availability = await AdvisorAvailability.findOne({ advisor: advisor._id }).lean()
  if (!availability) throw new AppError(409, "Your advisor hasn't set meeting times yet")

  const today = cairoNow(now)
  const day = toDay(date)
  const lastDay = toDay(today.date).getTime() + (BOOKING_WINDOW_DAYS - 1) * DAY_MS
  if (hasStarted(date, startTime, today)) throw new AppError(409, 'That time has already passed')
  if (day.getTime() > lastDay) {
    throw new AppError(409, `You can book up to ${BOOKING_WINDOW_DAYS} days ahead`)
  }
  if (!isTeachingDay(day, term)) throw new AppError(409, 'Appointments are on teaching days only')

  const weekday = dayOfDate(day)
  const time = availability.windows
    .filter((window) => window.day === weekday)
    .flatMap((window) => splitWindow(window, availability.appointmentLength))
    .find((t) => t.startTime === startTime)
  if (!time) throw new AppError(409, "That isn't one of your advisor's meeting times")

  // Every booked one from today on: one from earlier today may have started already.
  const booked = await Appointment.find({
    student: user._id,
    status: BOOKED,
    date: { $gte: toDay(today.date) },
  }).lean()
  const upcoming = booked.find((a) => !hasStarted(isoDate(a.date), a.startTime, today))
  if (upcoming) {
    throw new AppError(
      409,
      `You already have an appointment on ${describe(upcoming)}. Cancel it to book another`,
    )
  }

  const advisorHeld = await Appointment.find({
    advisor: advisor._id,
    date: day,
    status: { $in: [BOOKED, COMPLETED] },
  })
    .select('startTime endTime')
    .lean()
  if (
    overlapsHeld(
      advisorHeld.map((a) => ({ ...a, date })),
      date,
      time,
    )
  ) {
    throw new AppError(409, 'Someone just booked that time. Pick another')
  }

  const busy = await getBusyTimes([user._id], term)
  const clashes = clashesAt(busy.get(String(user._id)) ?? [], { date, ...time }, term)
  if (clashes.length) throw new AppError(409, `That time clashes with ${clashes[0].label}`)

  const appointment = new Appointment({
    reference: await nextReference(REFERENCE_PREFIXES.APPOINTMENT),
    student: user._id,
    advisor: advisor._id,
    term: term._id,
    date: day,
    day: weekday,
    ...time,
    office: availability.office,
    topic,
    studentNote,
  })
  appointment.changeStatus(BOOKED, user)
  try {
    await appointment.save()
  } catch (error) {
    if (error?.code === 11000)
      throw new AppError(409, 'Someone just booked that time. Pick another')
    throw error
  }

  await notify(
    advisor._id,
    NOTIFICATION_TYPES.APPOINTMENT_BOOKED,
    `${user.fullName} booked an appointment on ${describe(appointment)}`,
    { link: '/appointments' },
  )
  return reloadAppointment(appointment._id, user)
}

// ---------------------------------------------------------------------------
// Lists and actions
// ---------------------------------------------------------------------------

// Students see their own appointments; Advisors see their students' (optionally one
// student's, for that student's history).
export async function listAppointments(user, { student } = {}) {
  const filter = user.role === ROLES.ADVISOR ? { advisor: user._id } : { student: user._id }
  if (user.role === ROLES.ADVISOR && student) {
    if (!isId(student)) throw new AppError(400, 'Choose a valid student')
    filter.student = student
  }
  const appointments = await populateAppointment(
    Appointment.find(filter).sort({ date: -1, startTime: -1 }),
  ).lean()
  return appointments.map((appointment) => forViewer(user, appointment))
}

export async function cancelAppointment(user, id, body = {}, { now = new Date() } = {}) {
  const reason = typeof body.reason === 'string' ? body.reason.trim() : ''
  if (!reason) throw new AppError(400, 'Give a reason for cancelling')
  if (reason.length > 500) throw new AppError(400, 'Keep the reason under 500 characters')

  const appointment = await loadOwnAppointment(user, id)
  if (appointment.status !== BOOKED)
    throw new AppError(409, 'Only booked appointments can be cancelled')
  if (hasStarted(isoDate(appointment.date), appointment.startTime, cairoNow(now))) {
    throw new AppError(409, 'This appointment has already started')
  }
  appointment.cancelReason = reason
  appointment.changeStatus(CANCELLED, user, reason)
  await appointment.save()

  const other = user.role === ROLES.ADVISOR ? appointment.student : appointment.advisor
  await notify(
    other,
    NOTIFICATION_TYPES.APPOINTMENT_CANCELLED,
    `${user.fullName} cancelled the appointment on ${describe(appointment)}: ${reason}`,
    { link: '/appointments' },
  )
  return reloadAppointment(appointment._id, user)
}

// Notes and action items, checked the same way for adding and editing.
function parseNotes(body = {}) {
  const notes = typeof body.notes === 'string' ? body.notes.trim() : ''
  if (!notes) throw new AppError(400, 'Write your notes')
  if (notes.length > 4000) throw new AppError(400, 'Keep the notes under 4000 characters')
  const items = (Array.isArray(body.actionItems) ? body.actionItems : [])
    .map((text) => (typeof text === 'string' ? text.trim() : ''))
    .filter(Boolean)
  if (items.length > MAX_ACTION_ITEMS) {
    throw new AppError(400, `Add at most ${MAX_ACTION_ITEMS} action items`)
  }
  if (items.some((text) => text.length > 300)) {
    throw new AppError(400, 'Keep each action item under 300 characters')
  }
  return { notes, items }
}

const actionItemCount = (items) => `${items.length} action item${items.length === 1 ? '' : 's'}`

export async function completeAppointment(user, id, body = {}, { now = new Date() } = {}) {
  const { notes, items } = parseNotes(body)
  const appointment = await loadOwnAppointment(user, id)
  if (appointment.status !== BOOKED) {
    throw new AppError(409, 'Only booked appointments can be marked as done')
  }
  if (!hasStarted(isoDate(appointment.date), appointment.startTime, cairoNow(now))) {
    throw new AppError(409, 'You can mark it as done once the meeting has started')
  }
  appointment.notes = notes
  appointment.actionItems = items.map((text) => ({ text }))
  appointment.changeStatus(COMPLETED, user)
  await appointment.save()

  await notify(
    appointment.student,
    NOTIFICATION_TYPES.APPOINTMENT_COMPLETED,
    `${user.fullName} marked your appointment on ${describe(appointment)} as done${
      items.length ? `, with ${actionItemCount(items)} for you` : ''
    }`,
    { link: '/appointments' },
  )
  return reloadAppointment(appointment._id, user)
}

// The Advisor writes or corrects the notes, before or after the meeting (not once it's
// cancelled). An action item whose text is unchanged keeps the student's tick; new or
// reworded items start not done. The notes are private, so the student is told only
// when the action items of a meeting marked done change.
export async function editNotes(user, id, body = {}) {
  const { notes, items } = parseNotes(body)
  const appointment = await loadOwnAppointment(user, id)
  if (appointment.status === CANCELLED) {
    throw new AppError(409, "A cancelled appointment's notes can't be changed")
  }
  const before = appointment.actionItems.map((item) => item.text)
  const previous = new Map(appointment.actionItems.map((item) => [item.text, item]))
  appointment.notes = notes
  appointment.actionItems = items.map((text) => {
    const kept = previous.get(text)
    previous.delete(text)
    return kept ? { text, done: kept.done, doneAt: kept.doneAt } : { text }
  })
  await appointment.save()

  const itemsChanged = before.length !== items.length || before.some((t, i) => t !== items[i])
  if (appointment.status === COMPLETED && itemsChanged) {
    await notify(
      appointment.student,
      NOTIFICATION_TYPES.APPOINTMENT_COMPLETED,
      `${user.fullName} updated the action items for your appointment on ${describe(appointment)}`,
      { link: '/appointments' },
    )
  }
  return reloadAppointment(appointment._id, user)
}

// The student ticks an action item done or not done.
export async function setActionItemDone(user, id, itemId, body = {}) {
  if (typeof body.done !== 'boolean') throw new AppError(400, 'Say whether the item is done')
  const appointment = await loadOwnAppointment(user, id)
  if (appointment.status !== COMPLETED)
    throw new AppError(409, 'This appointment has no action items yet')
  const item = isId(itemId) ? appointment.actionItems.id(itemId) : null
  if (!item) throw new AppError(404, 'Action item not found')
  item.done = body.done
  item.doneAt = body.done ? new Date() : undefined
  await appointment.save()
  return reloadAppointment(appointment._id, user)
}

// ---------------------------------------------------------------------------
// Reminders: the student and the Advisor are reminded a day and an hour before
// ---------------------------------------------------------------------------

// How often the server looks for reminders to send.
export const REMINDER_SWEEP_INTERVAL_MS = 5 * 60 * 1000
const REMINDER_LEAD_MINUTES = Object.freeze({
  [APPOINTMENT_REMINDERS.HOUR]: 60,
  [APPOINTMENT_REMINDERS.DAY]: 24 * 60,
})

// Minutes from a moment (Cairo date and time) until a Cairo date and start time.
const minutesBetween = (from, date, startTime) =>
  (Date.parse(`${date}T00:00:00Z`) - Date.parse(`${from.date}T00:00:00Z`)) / 60000 +
  toMinutes(startTime) -
  toMinutes(from.time)

// The reminder due for a booked appointment now, or null. Within the hour: the hour
// reminder. Within the day: the day reminder, unless it was booked less than a day
// ahead (the booking itself was the notice). Each is sent once.
export function dueReminder(appointment, now = new Date()) {
  if (appointment.status !== BOOKED) return null
  const date = isoDate(appointment.date)
  const left = minutesBetween(cairoNow(now), date, appointment.startTime)
  if (left <= 0) return null
  const sent = appointment.remindersSent ?? []
  if (left <= REMINDER_LEAD_MINUTES.hour) {
    return sent.includes(APPOINTMENT_REMINDERS.HOUR) ? null : APPOINTMENT_REMINDERS.HOUR
  }
  if (left > REMINDER_LEAD_MINUTES.day || sent.includes(APPOINTMENT_REMINDERS.DAY)) return null
  const bookedAhead = appointment.createdAt
    ? minutesBetween(cairoNow(appointment.createdAt), date, appointment.startTime)
    : Infinity
  return bookedAhead > REMINDER_LEAD_MINUTES.day ? APPOINTMENT_REMINDERS.DAY : null
}

const reminderMessage = (kind, appointment, other) =>
  `${kind === APPOINTMENT_REMINDERS.HOUR ? 'Starting within the hour' : 'Tomorrow'}: your advising appointment with ${other.fullName}, ${describe(appointment)} in ${appointment.office}`

export async function sendAppointmentReminders(now = new Date()) {
  const today = cairoNow(now).date
  const appointments = await Appointment.find({
    status: BOOKED,
    date: { $gte: toDay(today), $lte: new Date(toDay(today).getTime() + 2 * DAY_MS) },
  })
    .populate('student', 'fullName')
    .populate('advisor', 'fullName')
    .lean()
  for (const appointment of appointments) {
    // A meeting whose student or advisor account is gone has nobody to remind.
    if (!appointment.student || !appointment.advisor) continue
    const kind = dueReminder(appointment, now)
    if (!kind) continue
    // Claimed atomically, so two sweeps never send the same reminder twice.
    const claimed = await Appointment.updateOne(
      { _id: appointment._id, status: BOOKED, remindersSent: { $ne: kind } },
      { $addToSet: { remindersSent: kind } },
    )
    if (!claimed.modifiedCount) continue
    const link = { link: '/appointments' }
    try {
      await notify(
        appointment.student._id,
        NOTIFICATION_TYPES.APPOINTMENT_REMINDER,
        reminderMessage(kind, appointment, appointment.advisor),
        link,
      )
      await notify(
        appointment.advisor._id,
        NOTIFICATION_TYPES.APPOINTMENT_REMINDER,
        reminderMessage(kind, appointment, appointment.student),
        link,
      )
    } catch (error) {
      // Give the claim back so the next sweep tries again, and go on with the others.
      await Appointment.updateOne({ _id: appointment._id }, { $pull: { remindersSent: kind } })
      console.error(`Could not send the ${kind} reminder for ${appointment.reference}:`, error)
    }
  }
}

export function startAppointmentReminderScheduler() {
  const run = () =>
    sendAppointmentReminders().catch((error) =>
      console.error('Could not send appointment reminders:', error),
    )
  void run()
  const interval = setInterval(run, REMINDER_SWEEP_INTERVAL_MS)
  interval.unref()
  return interval
}
