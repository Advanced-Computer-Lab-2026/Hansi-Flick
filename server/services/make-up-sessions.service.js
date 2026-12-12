import mongoose from 'mongoose'
import {
  DAY_LABELS,
  MAKE_UP_SESSION_STATUS,
  NOTIFICATION_TYPES,
  PUBLICATION_STATUS,
  REFERENCE_PREFIXES,
  ROLES,
  SLOT_TYPE_LABELS,
  TIME_SLOTS,
  formatTimeRange,
} from '../constants/index.js'
import {
  CourseOffering,
  MakeUpSession,
  Slot,
  StudentSchedule,
  Term,
  User,
} from '../models/index.js'
import AppError from '../utils/app-error.js'
import { nextReference } from '../utils/next-reference.js'
import { cairoNow } from './appointments.service.js'
import {
  MAX_SEARCH_DAYS,
  clashesAt,
  dayOfDate,
  findFreeRooms,
  findGroupFreeTimes,
  getBusyTimes,
  getGroupStudentIds,
  isTeachingDay,
  isoDate,
  toDay,
} from './free-time.service.js'
import { notify } from './notification.service.js'

// Owner: Layal. Make-up session planner (Sprint 3, feature 2).
//
// The Coordinator picks a lecture, tutorial or lab group and a date range, and sees
// every daily slot ranked by how many of the group's students are busy then (and who,
// and why). For the chosen time they see the rooms that are free, book one with a
// reason, and every student in the group is notified. A booked session counts as busy
// time for those students everywhere else (free-time service). Cancelling needs a
// reason and notifies the students again.
//
// "Who is busy when" and "which rooms are free" come only from the free-time service.

const { SCHEDULED, CANCELLED } = MAKE_UP_SESSION_STATUS
const DAY_MS = 24 * 60 * 60 * 1000
// The range the planner searches when the Coordinator doesn't pick one: two weeks.
export const DEFAULT_SEARCH_DAYS = 14
const MAX_REASON = 500
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

const isId = (value) => mongoose.isValidObjectId(value)
const text = (value) => (typeof value === 'string' ? value.trim() : '')
const addDays = (date, days) => isoDate(new Date(toDay(date).getTime() + days * DAY_MS))

// Whether a dated time has already started (Cairo time).
const hasStarted = (date, startTime, now) =>
  date < now.date || (date === now.date && startTime <= now.time)

// ---------------------------------------------------------------------------
// Pure helpers (unit-tested)
// ---------------------------------------------------------------------------

// The search range: from today by default, never before today, two weeks long unless
// the Coordinator picks an end. The free-time service caps it at MAX_SEARCH_DAYS.
export function parseRange({ from, to } = {}, today) {
  if (from !== undefined && from !== '' && !ISO_DATE.test(from)) {
    throw new AppError(400, 'Enter a valid start date')
  }
  if (to !== undefined && to !== '' && !ISO_DATE.test(to)) {
    throw new AppError(400, 'Enter a valid end date')
  }
  const start = from && from > today ? from : today
  const end = to || addDays(start, DEFAULT_SEARCH_DAYS - 1)
  if (end < start)
    throw new AppError(400, 'The end date must be on or after today and the start date')
  if ((toDay(end) - toDay(start)) / DAY_MS + 1 > MAX_SEARCH_DAYS) {
    throw new AppError(400, `Search at most ${MAX_SEARCH_DAYS} days at a time`)
  }
  return { from: start, to: end }
}

// Checks a booking request. Throws 400 with field errors; returns clean values.
export function parseBooking(body = {}) {
  const errors = []
  const fail = (field, message) => errors.push({ field, message })

  if (!isId(body.slot)) fail('slot', 'Choose a group')
  const date = text(body.date)
  if (!ISO_DATE.test(date)) fail('date', 'Choose a date')
  const time = TIME_SLOTS.find((slot) => slot.startTime === body.startTime)
  if (!time) fail('startTime', 'Choose one of the five daily time slots')
  const room = text(body.room).toUpperCase()
  if (!room) fail('room', 'Choose a room')
  const reason = text(body.reason)
  if (!reason) fail('reason', 'Say why the session is needed')
  if (reason.length > MAX_REASON) fail('reason', `Keep the reason under ${MAX_REASON} characters`)

  if (errors.length) throw new AppError(400, errors[0].message, errors)
  return {
    slot: String(body.slot),
    date,
    startTime: time.startTime,
    endTime: time.endTime,
    room,
    reason,
  }
}

// "CSEN 701 Tutorial 4"
export const groupName = (code, slot) =>
  `${code ?? 'Course'} ${SLOT_TYPE_LABELS[slot.slotType] ?? slot.slotType} ${slot.groupNumber}`

// "Saturday 12 Dec 2026, 10:00 AM–11:30 AM in C7.201"
export function describeSession(session) {
  const date = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(toDay(session.date))
  return `${DAY_LABELS[session.day] ?? session.day} ${date}, ${formatTimeRange(session.startTime, session.endTime)} in ${session.room}`
}

// ---------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------

async function currentTerm() {
  const term = await Term.findCurrent()
  if (!term) throw new AppError(409, 'There is no academic term yet')
  return term
}

// A group with its course code, for messages and responses.
async function loadGroup(slotId) {
  if (!isId(slotId)) throw new AppError(404, 'Group not found')
  const slot = await Slot.findById(slotId)
    .select('offering term slotType groupNumber lectureGroup meetings assignedCount')
    .populate({
      path: 'offering',
      select: 'course publicationStatus',
      populate: { path: 'course', select: 'code name' },
    })
    .populate('term')
    .lean()
  if (!slot) throw new AppError(404, 'Group not found')
  return slot
}

// A group of the current term: only those are listed, planned and shown to students,
// so a session for another term's group could never be seen or cancelled.
async function loadCurrentGroup(slotId) {
  const [slot, term] = await Promise.all([loadGroup(slotId), currentTerm()])
  if (String(slot.term?._id ?? slot.term) !== String(term._id)) {
    throw new AppError(409, 'Make-up sessions can only be planned for groups of the current term')
  }
  if (slot.offering?.publicationStatus !== PUBLICATION_STATUS.PUBLISHED) {
    throw new AppError(409, 'Make-up sessions can only be planned for published courses')
  }
  return slot
}

// The message for a booking the database refused because another one took the same
// room or group time first (the unique indexes on the model), or null.
export function bookingConflictMessage(error, values) {
  if (error?.code !== 11000) return null
  const keys = Object.keys(error.keyPattern ?? {})
  if (keys.includes('room')) return `${values.room} was just booked at that time. Pick another room`
  if (keys.includes('slot')) return 'This group already has a make-up session at that time'
  return null
}

const populateSession = (query) =>
  query
    .populate({
      path: 'offering',
      select: 'course',
      populate: { path: 'course', select: 'code name' },
    })
    .populate('slot', 'slotType groupNumber lectureGroup assignedCount')
    .populate('createdBy', 'fullName')
    .populate('history.by', 'fullName role')

const reloadSession = (id) => populateSession(MakeUpSession.findById(id)).lean()

async function notifyGroup(studentIds, type, message) {
  await Promise.all(
    studentIds.map((student) => notify(student, type, message, { link: '/make-up-sessions' })),
  )
}

// ---------------------------------------------------------------------------
// Coordinator: planning
// ---------------------------------------------------------------------------

// Every course offering of the current term with its groups and how many students
// each has, for the group picker.
export async function listGroups() {
  const term = await currentTerm()
  const [offerings, slots] = await Promise.all([
    // Only published offerings have students (req 27), so only they need make-ups.
    CourseOffering.find({ term: term._id, publicationStatus: PUBLICATION_STATUS.PUBLISHED })
      .select('course')
      .populate('course', 'code name')
      .lean(),
    Slot.find({ term: term._id })
      .select('offering slotType groupNumber lectureGroup meetings assignedCount')
      .lean(),
  ])
  const slotsByOffering = new Map()
  for (const slot of slots) {
    const key = String(slot.offering)
    if (!slotsByOffering.has(key)) slotsByOffering.set(key, [])
    slotsByOffering.get(key).push(slot)
  }
  const typeOrder = Object.keys(SLOT_TYPE_LABELS)
  const groups = offerings
    .map((offering) => ({
      _id: offering._id,
      course: offering.course,
      groups: (slotsByOffering.get(String(offering._id)) ?? [])
        .map((slot) => ({
          _id: slot._id,
          slotType: slot.slotType,
          groupNumber: slot.groupNumber,
          lectureGroup: slot.lectureGroup,
          meetings: slot.meetings,
          studentCount: slot.assignedCount ?? 0,
        }))
        .sort(
          (a, b) =>
            typeOrder.indexOf(a.slotType) - typeOrder.indexOf(b.slotType) ||
            a.groupNumber - b.groupNumber,
        ),
    }))
    .filter((offering) => offering.groups.length > 0)
    .sort((a, b) => (a.course?.code ?? '').localeCompare(b.course?.code ?? ''))
  return {
    term: { _id: term._id, academicYear: term.academicYear, season: term.season },
    offerings: groups,
  }
}

// Every daily slot in the range, best first: fewest students busy, then earliest.
// Times that have already started are left out. Each clash names the student and
// what they have then.
export async function getFreeTimes(query = {}, { now = new Date() } = {}) {
  const slot = await loadCurrentGroup(query.slot)
  const today = cairoNow(now)
  const range = parseRange(query, today.date)
  const result = await findGroupFreeTimes({ slotId: slot._id, ...range })

  const options = result.options.filter((o) => !hasStarted(o.date, o.startTime, today))
  const studentIds = [...new Set(options.flatMap((o) => o.clashes.map((c) => c.student)))]
  const students = await User.find({ _id: { $in: studentIds } })
    .select('fullName studentId')
    .lean()
  const byId = new Map(students.map((s) => [String(s._id), s]))

  return {
    group: {
      _id: slot._id,
      name: groupName(slot.offering?.course?.code, slot),
      course: slot.offering?.course,
      slotType: slot.slotType,
      groupNumber: slot.groupNumber,
      meetings: slot.meetings,
    },
    ...range,
    totalStudents: result.studentIds.length,
    options: options.map((option) => ({
      ...option,
      clashes: option.clashes.map((clash) => ({
        student: byId.get(clash.student) ?? { _id: clash.student },
        reasons: clash.items.map((item) => item.label),
      })),
    })),
  }
}

// The rooms free at a dated time, the group's own usual rooms first.
export async function getFreeRooms(query = {}) {
  const slot = await loadCurrentGroup(query.slot)
  const date = text(query.date)
  if (!ISO_DATE.test(date)) throw new AppError(400, 'Choose a date')
  const time = TIME_SLOTS.find((t) => t.startTime === query.startTime)
  if (!time) throw new AppError(400, 'Choose one of the five daily time slots')

  const rooms = await findFreeRooms({ term: slot.term, date, ...time })
  const usual = new Set((slot.meetings ?? []).map((m) => String(m.room).trim().toUpperCase()))
  return {
    rooms: [...rooms.filter((r) => usual.has(r)), ...rooms.filter((r) => !usual.has(r))],
    usualRooms: rooms.filter((r) => usual.has(r)),
  }
}

// ---------------------------------------------------------------------------
// Coordinator: booking and cancelling
// ---------------------------------------------------------------------------

export async function bookSession(user, body, { now = new Date() } = {}) {
  const values = parseBooking(body)
  const slot = await loadCurrentGroup(values.slot)
  const { term } = slot
  const today = cairoNow(now)

  if (hasStarted(values.date, values.startTime, today)) {
    throw new AppError(409, 'That time has already passed')
  }
  if (!isTeachingDay(values.date, term)) {
    throw new AppError(409, 'Make-up sessions are on teaching days of this term only')
  }

  const studentIds = await getGroupStudentIds(slot._id)
  if (studentIds.length === 0) throw new AppError(409, 'No students take this group yet')

  const date = toDay(values.date)
  const duplicate = await MakeUpSession.exists({
    slot: slot._id,
    date,
    startTime: values.startTime,
    status: SCHEDULED,
  })
  if (duplicate) throw new AppError(409, 'This group already has a make-up session at that time')

  const rooms = await findFreeRooms({
    term,
    date: values.date,
    startTime: values.startTime,
    endTime: values.endTime,
  })
  if (!rooms.includes(values.room)) {
    throw new AppError(409, `${values.room} is not free at that time. Pick another room`)
  }

  // Booking with some students busy is the Coordinator's call (the planner showed
  // who); the response says how many.
  const busy = await getBusyTimes(studentIds, term)
  const when = { date: values.date, startTime: values.startTime, endTime: values.endTime }
  const clashCount = [...busy.values()].filter(
    (items) => clashesAt(items, when, term).length,
  ).length

  const session = new MakeUpSession({
    reference: await nextReference(REFERENCE_PREFIXES.MAKE_UP_SESSION),
    term: term._id,
    offering: slot.offering._id,
    slot: slot._id,
    date,
    day: dayOfDate(date),
    startTime: values.startTime,
    endTime: values.endTime,
    room: values.room,
    reason: values.reason,
    createdBy: user._id,
  })
  session.changeStatus(SCHEDULED, user)
  try {
    await session.save()
  } catch (error) {
    // Another booking took the room or the group's time between the checks above
    // and this save; nobody has been notified yet.
    const message = bookingConflictMessage(error, values)
    if (message) throw new AppError(409, message)
    throw error
  }

  const name = groupName(slot.offering?.course?.code, slot)
  await notifyGroup(
    studentIds,
    NOTIFICATION_TYPES.MAKE_UP_SCHEDULED,
    `${name} has a make-up session on ${describeSession(session)}. Reason: ${values.reason}`,
  )
  return { session: await reloadSession(session._id), totalStudents: studentIds.length, clashCount }
}

export async function cancelSession(user, id, body = {}, { now = new Date() } = {}) {
  const reason = text(body.reason)
  if (!reason) throw new AppError(400, 'Give a reason for cancelling')
  if (reason.length > MAX_REASON) {
    throw new AppError(400, `Keep the reason under ${MAX_REASON} characters`)
  }
  if (!isId(id)) throw new AppError(404, 'Make-up session not found')
  const session = await MakeUpSession.findById(id)
  if (!session) throw new AppError(404, 'Make-up session not found')
  if (session.status !== SCHEDULED) {
    throw new AppError(409, 'Only scheduled make-up sessions can be cancelled')
  }
  if (hasStarted(isoDate(session.date), session.startTime, cairoNow(now))) {
    throw new AppError(409, 'This make-up session has already started')
  }

  session.cancelReason = reason
  session.changeStatus(CANCELLED, user, reason)
  await session.save()

  const slot = await loadGroup(session.slot)
  const studentIds = await getGroupStudentIds(session.slot)
  await notifyGroup(
    studentIds,
    NOTIFICATION_TYPES.MAKE_UP_CANCELLED,
    `The ${groupName(slot.offering?.course?.code, slot)} make-up session on ${describeSession(session)} is cancelled. Reason: ${reason}`,
  )
  return reloadSession(session._id)
}

// ---------------------------------------------------------------------------
// Lists
// ---------------------------------------------------------------------------

// The Coordinator sees every session of the current term; a student sees the
// sessions of the groups in their own schedule.
export async function listSessions(user) {
  const term = await currentTerm()
  const filter = { term: term._id }
  if (user.role !== ROLES.COORDINATOR) {
    const schedule = await StudentSchedule.findOne({ term: term._id, student: user._id })
      .select('entries.slots')
      .lean()
    const slotIds = (schedule?.entries ?? []).flatMap((entry) => entry.slots ?? [])
    filter.slot = { $in: slotIds }
  }
  const sessions = await populateSession(
    MakeUpSession.find(filter).sort({ date: 1, startTime: 1 }),
  ).lean()
  return {
    term: { _id: term._id, academicYear: term.academicYear, season: term.season },
    sessions,
  }
}
