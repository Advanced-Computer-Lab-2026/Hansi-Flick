import {
  APPOINTMENT_STATUS,
  DAYS,
  MAKE_UP_SESSION_STATUS,
  MEETING_FREQUENCIES,
  MEETING_WEEKS,
  SLOT_TYPE_LABELS,
  TIME_SLOTS,
} from '../constants/index.js'
import { Appointment, MakeUpSession, Slot, StudentSchedule } from '../models/index.js'
import AppError from '../utils/app-error.js'
import { cairoDay } from './calendar-events.js'

// Owner: Goda. Shared by Sprint 3 features 2 (make-up sessions, Layal), 3 (advising
// appointments) and 4 (auto-scheduler). One place answers "who is busy when", so a
// make-up session, an appointment and a class can never land on top of each other.
//
// A student is busy during:
//   - their class meetings: every week, or odd/even weeks only (as on the timetable)
//   - scheduled make-up sessions of any group in their schedule: one date only
//   - their booked or completed advising appointments: one date only
//
// Dates are calendar days in Cairo, passed as "YYYY-MM-DD" or a Date, and returned as
// "YYYY-MM-DD". Times are "HH:mm".
//
// Main functions:
//   getBusyTimes(studentIds, term, { excludeMakeUpSessionId, excludeAppointmentId })
//       -> Map(studentId -> busy items)
//   getStudentClashes(studentId, term, { date, startTime, endTime }, options)
//       -> the busy items that clash (empty = free)
//   getGroupStudentIds(slotId) -> the students whose schedule has this group
//   findGroupFreeTimes({ slotId, from, to }) -> every slot of every teaching day,
//       fewest clashing students first
//   findFreeRooms({ term, date, startTime, endTime, excludeMakeUpSessionId })
//       -> rooms with no class or make-up session at that time

export const BUSY_KINDS = Object.freeze({
  CLASS: 'class',
  MAKE_UP: 'makeUp',
  APPOINTMENT: 'appointment',
})

const DAY_MS = 24 * 60 * 60 * 1000
// The longest range findGroupFreeTimes searches, so a request stays fast.
export const MAX_SEARCH_DAYS = 28

// JavaScript weekday (Sunday = 0) to GUC day; Friday is not a teaching day.
const DAY_BY_WEEKDAY = [
  DAYS.SUNDAY,
  DAYS.MONDAY,
  DAYS.TUESDAY,
  DAYS.WEDNESDAY,
  DAYS.THURSDAY,
  null,
  DAYS.SATURDAY,
]

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

// ---------------------------------------------------------------------------
// Dates and weeks (pure)
// ---------------------------------------------------------------------------

// A calendar day in Cairo as midnight UTC. "2026-12-12" is taken as that day.
export function toDay(date) {
  if (typeof date === 'string' && ISO_DATE.test(date)) {
    const [year, month, day] = date.split('-').map(Number)
    const result = new Date(Date.UTC(year, month - 1, day))
    if (result.getUTCDate() !== day) throw new AppError(400, `${date} is not a valid date`)
    return result
  }
  const parsed = new Date(date)
  if (Number.isNaN(parsed.getTime())) throw new AppError(400, 'Enter a valid date')
  return cairoDay(parsed)
}

export const isoDate = (date) => toDay(date).toISOString().slice(0, 10)

// The GUC day (DAYS) a date falls on, or null on Friday.
export const dayOfDate = (date) => DAY_BY_WEEKDAY[toDay(date).getUTCDay()]

// Odd or even teaching week, as in calendar-events.js: GUC weeks start on Saturday,
// and the week teaching starts in is week 1 (odd).
export function weekParity(date, teachingStart) {
  const start = cairoDay(teachingStart)
  const weekStart = start.getTime() - ((start.getUTCDay() + 1) % 7) * DAY_MS
  const week = Math.floor((toDay(date).getTime() - weekStart) / (7 * DAY_MS)) + 1
  return week % 2 === 1 ? MEETING_WEEKS.ODD : MEETING_WEEKS.EVEN
}

// Whether classes run on this date: inside the teaching period and not a Friday.
export function isTeachingDay(date, term) {
  const day = toDay(date)
  return (
    dayOfDate(day) !== null &&
    day >= cairoDay(term.teachingStart) &&
    day <= cairoDay(term.teachingEnd)
  )
}

const timesOverlap = (a, b) => a.startTime < b.endTime && b.startTime < a.endTime

// Whether one busy item takes up the given dated time. Classes only count on teaching
// days, and every-other-week ones only in their odd or even weeks.
export function busyItemClashes(item, when, term) {
  if (!timesOverlap(item, when)) return false
  if (item.kind !== BUSY_KINDS.CLASS) return item.date === isoDate(when.date)
  if (item.day !== dayOfDate(when.date) || !isTeachingDay(when.date, term)) return false
  if (item.frequency !== MEETING_FREQUENCIES.BIWEEKLY) return true
  return (item.weeks ?? MEETING_WEEKS.ODD) === weekParity(when.date, term.teachingStart)
}

// The busy items in a list that clash with the given dated time.
export const clashesAt = (busyItems, when, term) =>
  busyItems.filter((item) => busyItemClashes(item, when, term))

// ---------------------------------------------------------------------------
// Busy times (database)
// ---------------------------------------------------------------------------

const groupLabel = (code, slot) =>
  `${code ?? 'Course'} ${SLOT_TYPE_LABELS[slot.slotType]} ${slot.groupNumber}`

// Every busy item of each student in the term. Pass the id of a make-up session or
// appointment being moved to leave it out.
export async function getBusyTimes(
  studentIds,
  term,
  { excludeMakeUpSessionId, excludeAppointmentId } = {},
) {
  const ids = [...new Set(studentIds.map(String))]
  const busy = new Map(ids.map((id) => [id, []]))
  if (ids.length === 0) return busy

  const schedules = await StudentSchedule.find({ term: term._id, student: { $in: ids } })
    .select('student entries')
    .populate({ path: 'entries.course', select: 'code' })
    .populate({ path: 'entries.slots', select: 'slotType groupNumber meetings' })
    .lean()

  // Which students take each group, for the make-up sessions below.
  const studentsBySlot = new Map()
  for (const schedule of schedules) {
    const items = busy.get(String(schedule.student))
    for (const entry of schedule.entries ?? []) {
      for (const slot of entry.slots ?? []) {
        if (!slot?._id) continue
        const slotId = String(slot._id)
        if (!studentsBySlot.has(slotId)) studentsBySlot.set(slotId, [])
        studentsBySlot.get(slotId).push(items)
        for (const meeting of slot.meetings ?? []) {
          items.push({
            kind: BUSY_KINDS.CLASS,
            label: groupLabel(entry.course?.code, slot),
            day: meeting.day,
            startTime: meeting.startTime,
            endTime: meeting.endTime,
            frequency: meeting.frequency,
            weeks: meeting.weeks,
            room: meeting.room,
            slot: slotId,
          })
        }
      }
    }
  }

  const makeUps = await MakeUpSession.find({
    term: term._id,
    status: MAKE_UP_SESSION_STATUS.SCHEDULED,
    slot: { $in: [...studentsBySlot.keys()] },
    ...(excludeMakeUpSessionId && { _id: { $ne: excludeMakeUpSessionId } }),
  })
    .populate({ path: 'offering', select: 'course', populate: { path: 'course', select: 'code' } })
    .lean()
  for (const session of makeUps) {
    const item = {
      kind: BUSY_KINDS.MAKE_UP,
      label: `${session.offering?.course?.code ?? 'Course'} make-up session (${session.reference})`,
      date: isoDate(session.date),
      day: session.day,
      startTime: session.startTime,
      endTime: session.endTime,
      room: session.room,
      slot: String(session.slot),
      sourceId: String(session._id),
    }
    for (const items of studentsBySlot.get(String(session.slot)) ?? []) items.push(item)
  }

  const appointments = await Appointment.find({
    term: term._id,
    // A completed meeting still took place at that time.
    status: { $in: [APPOINTMENT_STATUS.BOOKED, APPOINTMENT_STATUS.COMPLETED] },
    student: { $in: ids },
    ...(excludeAppointmentId && { _id: { $ne: excludeAppointmentId } }),
  }).lean()
  for (const appointment of appointments) {
    busy.get(String(appointment.student)).push({
      kind: BUSY_KINDS.APPOINTMENT,
      label: `Advising appointment (${appointment.reference})`,
      date: isoDate(appointment.date),
      day: appointment.day,
      startTime: appointment.startTime,
      endTime: appointment.endTime,
      room: appointment.office,
      sourceId: String(appointment._id),
    })
  }

  return busy
}

// What one student already has at the given dated time; empty when they are free.
export async function getStudentClashes(studentId, term, when, options) {
  const busy = await getBusyTimes([studentId], term, options)
  return clashesAt(busy.get(String(studentId)) ?? [], when, term)
}

// The students whose schedule includes this lecture, tutorial or lab group.
export async function getGroupStudentIds(slotId) {
  const schedules = await StudentSchedule.find({ 'entries.slots': slotId }).select('student').lean()
  return schedules.map((schedule) => String(schedule.student))
}

// ---------------------------------------------------------------------------
// Free times for a group (feature 2)
// ---------------------------------------------------------------------------

// The teaching days from `from` to `to` (both included, at most MAX_SEARCH_DAYS),
// limited to the teaching period.
export function teachingDaysBetween(from, to, term) {
  const start = toDay(from)
  const end = toDay(to)
  if (end < start) throw new AppError(400, 'The end date must be on or after the start date')
  if ((end - start) / DAY_MS + 1 > MAX_SEARCH_DAYS) {
    throw new AppError(400, `Search at most ${MAX_SEARCH_DAYS} days at a time`)
  }
  const days = []
  for (let day = start; day <= end; day = new Date(day.getTime() + DAY_MS)) {
    if (isTeachingDay(day, term)) days.push(day)
  }
  return days
}

// Every daily slot on every teaching day in the range, with how many of the group's
// students are busy then and why. Best first: fewest clashes, then earliest.
export async function findGroupFreeTimes({ slotId, from, to, excludeMakeUpSessionId }) {
  const slot = await Slot.findById(slotId).populate('term').lean()
  if (!slot) throw new AppError(404, 'Group not found')
  const { term } = slot

  const studentIds = await getGroupStudentIds(slotId)
  const busy = await getBusyTimes(studentIds, term, { excludeMakeUpSessionId })

  const options = []
  for (const day of teachingDaysBetween(from, to, term)) {
    for (const time of TIME_SLOTS) {
      const when = { date: day, startTime: time.startTime, endTime: time.endTime }
      const clashes = []
      for (const [student, items] of busy) {
        const found = clashesAt(items, when, term)
        if (found.length > 0) clashes.push({ student, items: found })
      }
      options.push({
        date: isoDate(day),
        day: dayOfDate(day),
        slotNumber: time.number,
        startTime: time.startTime,
        endTime: time.endTime,
        totalStudents: studentIds.length,
        clashCount: clashes.length,
        clashes,
      })
    }
  }
  options.sort(
    (a, b) =>
      a.clashCount - b.clashCount || a.date.localeCompare(b.date) || a.slotNumber - b.slotNumber,
  )
  return { slot, term, studentIds, options }
}

// ---------------------------------------------------------------------------
// Free rooms (feature 2)
// ---------------------------------------------------------------------------

// The rooms the term's timetable uses that have no class meeting and no scheduled
// make-up session at the given dated time.
export async function findFreeRooms({ term, date, startTime, endTime, excludeMakeUpSessionId }) {
  const when = { date, startTime, endTime }
  const slots = await Slot.find({ term: term._id }).select('meetings').lean()

  const allRooms = new Set()
  const taken = new Set()
  for (const slot of slots) {
    for (const meeting of slot.meetings ?? []) {
      const room = String(meeting.room).trim().toUpperCase()
      allRooms.add(room)
      if (busyItemClashes({ ...meeting, kind: BUSY_KINDS.CLASS }, when, term)) taken.add(room)
    }
  }

  const sessions = await MakeUpSession.find({
    term: term._id,
    date: toDay(date),
    status: MAKE_UP_SESSION_STATUS.SCHEDULED,
    ...(excludeMakeUpSessionId && { _id: { $ne: excludeMakeUpSessionId } }),
  })
    .select('room startTime endTime')
    .lean()
  for (const session of sessions) {
    if (timesOverlap(session, when)) taken.add(session.room)
  }

  return [...allRooms]
    .filter((room) => !taken.has(room))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
}
