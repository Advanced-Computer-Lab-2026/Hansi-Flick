import mongoose from 'mongoose'
import {
  ROLES,
  SCHEDULE_STATUS,
  SCHEDULE_STATUS_LABELS,
  SLOT_TYPE_LABELS,
  SLOT_TYPES,
  meetingsClash,
} from '../constants/index.js'
import { Slot, StudentSchedule, User } from '../models/index.js'
import AppError from '../utils/app-error.js'
import { lectureGroupConflict } from './slot-lecture-group.js'
import { resolveTerm, termSummary } from './schedules.service.js'

// Owner: Goda. Lecture, tutorial and lab slots in an advising student's draft
// schedule (reqs 75-78). The draft and its courses come from Mohy (62, 63) and
// Layal (71-74); this only picks the slots of courses already in it.
//
// Rules:
// - Only the student's assigned Advisor or any Coordinator, and only on a Draft
//   (a schedule that is ready for review or processed changes through slot-change
//   requests, reqs 40-48).
// - One slot of each type per course, and only types the course has hours for.
// - A slot may not overlap any other slot in the student's week.
// - Seats change with a conditional $inc inside a transaction, so two users can
//   never take the same final seat and a failed step undoes the others.
// The auto-scheduler (auto-scheduler.service.js, Sprint 3) reuses the exported steps.

export const SLOT_FIELDS =
  'offering slotType groupNumber lectureGroup maxCapacity assignedCount meetings'
const TYPE_ORDER = [SLOT_TYPES.LECTURE, SLOT_TYPES.TUTORIAL, SLOT_TYPES.LAB]
const HOURS_FIELD = {
  [SLOT_TYPES.LECTURE]: 'lectureHours',
  [SLOT_TYPES.TUTORIAL]: 'tutorialHours',
  [SLOT_TYPES.LAB]: 'labHours',
}

const isId = (value) => mongoose.isValidObjectId(value)
const same = (a, b) => String(a?._id ?? a) === String(b?._id ?? b)
const typeName = (type) => SLOT_TYPE_LABELS[type].toLowerCase()
const slotName = (slot) => `${SLOT_TYPE_LABELS[slot.slotType]} ${slot.groupNumber}`

// The slot types a course needs: the ones it has hours for.
export const requiredTypes = (course) => TYPE_ORDER.filter((type) => course[HOURS_FIELD[type]] > 0)

export async function inTransaction(work) {
  const session = await mongoose.startSession()
  try {
    let result
    await session.withTransaction(async () => {
      result = await work(session)
    })
    return result
  } finally {
    await session.endSession()
  }
}

// ---------------------------------------------------------------------------
// Loading and access
// ---------------------------------------------------------------------------

export async function loadStudent(studentId) {
  if (!isId(studentId)) throw new AppError(404, 'Advising student not found')
  const student = await User.findOne({ _id: studentId, role: ROLES.ADVISING_STUDENT })
    .select('fullName studentId major currentSemester assignedAdvisor')
    .populate('assignedAdvisor', 'fullName')
    .lean()
  if (!student) throw new AppError(404, 'Advising student not found')
  return student
}

export function assertCanAssign(user, student) {
  if (user.role === ROLES.COORDINATOR) return
  if (
    user.role === ROLES.ADVISOR &&
    student.assignedAdvisor &&
    same(student.assignedAdvisor, user)
  ) {
    return
  }
  throw new AppError(403, "Only the student's assigned Advisor or a Coordinator can assign slots")
}

export function loadDraft(studentId, termId, session = null) {
  return StudentSchedule.findOne({ student: studentId, term: termId })
    .session(session)
    .populate('entries.course', 'code name creditHours lectureHours tutorialHours labHours')
    .populate('entries.offering', 'instructors publicationStatus')
}

// Why slots can't be changed now, or null.
export function blockedReason(schedule) {
  if (!schedule) return 'This student has no schedule for this term yet'
  if (schedule.status !== SCHEDULE_STATUS.DRAFT) {
    return `The schedule is ${SCHEDULE_STATUS_LABELS[schedule.status].toLowerCase()}, so slots change through slot-change requests`
  }
  return null
}

// Everything the request names, checked in one place. Inside a transaction when
// a session is given, so the checks see the same data the change writes to.
async function loadContext(user, studentId, courseId, query, session = null) {
  const student = await loadStudent(studentId)
  assertCanAssign(user, student)
  const term = await resolveTerm(query?.term)
  const schedule = await loadDraft(student._id, term._id, session)
  const reason = blockedReason(schedule)
  if (reason) throw new AppError(409, reason)
  if (!isId(courseId)) throw new AppError(404, "This course isn't in the student's draft")
  const entry = schedule.entries.find((item) => same(item.course, courseId))
  if (!entry) throw new AppError(404, "This course isn't in the student's draft")
  return { student, term, schedule, entry }
}

// ---------------------------------------------------------------------------
// Clashes
// ---------------------------------------------------------------------------

// Every meeting of the student's assigned slots, labelled, except the ones listed.
export async function weekMeetings(schedule, exceptSlotIds = [], session = null) {
  const slotIds = schedule.entries.flatMap((entry) => entry.slots)
  const slots = await Slot.find({ _id: { $in: slotIds } })
    .session(session)
    .select(SLOT_FIELDS)
    .lean()
  const byId = new Map(slots.map((slot) => [String(slot._id), slot]))
  return schedule.entries.flatMap((entry) =>
    entry.slots
      .filter((id) => !exceptSlotIds.some((except) => same(except, id)))
      .map((id) => byId.get(String(id)))
      .filter(Boolean)
      .flatMap((slot) =>
        slot.meetings.map((meeting) => ({
          courseCode: entry.course.code,
          slotType: slot.slotType,
          groupNumber: slot.groupNumber,
          meeting,
        })),
      ),
  )
}

const clashesOf = (slot, others) =>
  slot.meetings.flatMap((meeting) =>
    others
      .filter((other) => meetingsClash(meeting, other.meeting))
      .map((other) => ({
        courseCode: other.courseCode,
        slotType: other.slotType,
        groupNumber: other.groupNumber,
        day: other.meeting.day,
        startTime: other.meeting.startTime,
        endTime: other.meeting.endTime,
      })),
  )

export const slotView = (slot) => ({
  _id: slot._id,
  slotType: slot.slotType,
  groupNumber: slot.groupNumber,
  lectureGroup: slot.lectureGroup ?? null,
  maxCapacity: slot.maxCapacity,
  assignedCount: slot.assignedCount,
  seatsLeft: Math.max(0, slot.maxCapacity - slot.assignedCount),
  meetings: slot.meetings,
})

// ---------------------------------------------------------------------------
// Overview: the draft's courses and the slots each has (the page's main table)
// ---------------------------------------------------------------------------

export async function getOverview(user, studentId, query = {}) {
  const student = await loadStudent(studentId)
  assertCanAssign(user, student)
  const term = await resolveTerm(query.term)
  const schedule = await loadDraft(student._id, term._id)
  const reason = blockedReason(schedule)
  const assigned = schedule
    ? await Slot.find({ _id: { $in: schedule.entries.flatMap((entry) => entry.slots) } })
        .select(SLOT_FIELDS)
        .lean()
    : []
  const byId = new Map(assigned.map((slot) => [String(slot._id), slot]))

  const courses = (schedule?.entries ?? [])
    .map((entry) => {
      const slots = entry.slots.map((id) => byId.get(String(id))).filter(Boolean)
      const required = requiredTypes(entry.course)
      return {
        course: {
          _id: entry.course._id,
          code: entry.course.code,
          name: entry.course.name,
          creditHours: entry.course.creditHours,
        },
        offering: {
          _id: entry.offering?._id ?? entry.offering,
          instructors: entry.offering?.instructors ?? [],
          publicationStatus: entry.offering?.publicationStatus ?? null,
        },
        isMandatory: entry.isMandatory,
        requiredTypes: required,
        slots: slots.map(slotView),
        missingTypes: required.filter((type) => !slots.some((slot) => slot.slotType === type)),
      }
    })
    .sort((a, b) => a.course.code.localeCompare(b.course.code))

  return {
    student: {
      _id: student._id,
      fullName: student.fullName,
      studentId: student.studentId,
      major: student.major,
      currentSemester: student.currentSemester,
      advisor: student.assignedAdvisor?.fullName ?? null,
    },
    term: termSummary(term),
    schedule: schedule
      ? { _id: schedule._id, status: schedule.status, version: schedule.version }
      : null,
    canEdit: reason === null,
    blockedReason: reason,
    courses,
  }
}

// ---------------------------------------------------------------------------
// Req 75: a course's lecture, tutorial and lab slots with remaining capacity
// ---------------------------------------------------------------------------

export async function getCourseSlots(user, studentId, courseId, query = {}) {
  const student = await loadStudent(studentId)
  assertCanAssign(user, student)
  const term = await resolveTerm(query.term)
  const schedule = await loadDraft(student._id, term._id)
  if (!schedule) throw new AppError(404, 'This student has no schedule for this term yet')
  if (!isId(courseId)) throw new AppError(404, "This course isn't in the student's draft")
  const entry = schedule.entries.find((item) => same(item.course, courseId))
  if (!entry) throw new AppError(404, "This course isn't in the student's draft")

  const reason = blockedReason(schedule)
  const required = requiredTypes(entry.course)
  const offeringSlots = await Slot.find({ offering: entry.offering._id ?? entry.offering })
    .select(SLOT_FIELDS)
    .sort({ slotType: 1, groupNumber: 1 })
    .lean()

  const assignedSlots = offeringSlots.filter((slot) => entry.slots.some((id) => same(id, slot)))
  const groups = await Promise.all(
    TYPE_ORDER.filter(
      (type) => required.includes(type) || offeringSlots.some((slot) => slot.slotType === type),
    ).map(async (type) => {
      const current = offeringSlots.find(
        (slot) => slot.slotType === type && entry.slots.some((id) => same(id, slot)),
      )
      // A slot is compared with the rest of the week, leaving out the one it would replace.
      const others = await weekMeetings(schedule, current ? [current._id] : [])
      const otherCourseSlots = assignedSlots.filter((slot) => !same(slot, current))
      return {
        slotType: type,
        required: required.includes(type),
        assignedSlot: current?._id ?? null,
        slots: offeringSlots
          .filter((slot) => slot.slotType === type)
          .map((slot) => {
            const isAssigned = Boolean(current && same(current, slot))
            const clashes = isAssigned ? [] : clashesOf(slot, others)
            const groupConflict = isAssigned ? null : lectureGroupConflict(slot, otherCourseSlots)
            const view = slotView(slot)
            return {
              ...view,
              clashes,
              groupConflict,
              assigned: isAssigned,
              available:
                !isAssigned && !groupConflict && view.seatsLeft > 0 && clashes.length === 0,
            }
          }),
      }
    }),
  )

  return {
    course: {
      _id: entry.course._id,
      code: entry.course.code,
      name: entry.course.name,
      creditHours: entry.course.creditHours,
    },
    offering: {
      _id: entry.offering._id,
      instructors: entry.offering.instructors ?? [],
      publicationStatus: entry.offering.publicationStatus,
    },
    canEdit: reason === null,
    blockedReason: reason,
    groups,
  }
}

// ---------------------------------------------------------------------------
// Shared steps for 76-78
// ---------------------------------------------------------------------------

// A slot of this course's offering, of a type the course needs.
export async function loadSlotOfEntry(entry, slotId, session) {
  if (!isId(slotId)) {
    throw new AppError(400, 'Choose a slot of this course', [
      { field: 'slots', message: 'Choose a slot of this course' },
    ])
  }
  const slot = await Slot.findById(slotId).session(session).select(SLOT_FIELDS).lean()
  if (!slot || !same(slot.offering, entry.offering)) {
    throw new AppError(400, `That slot isn't a group of ${entry.course.code}`, [
      { field: 'slots', message: 'Choose a slot of this course' },
    ])
  }
  if (!requiredTypes(entry.course).includes(slot.slotType)) {
    throw new AppError(400, `${entry.course.code} has no ${typeName(slot.slotType)} hours`, [
      { field: 'slots', message: `This course doesn't take a ${typeName(slot.slotType)}` },
    ])
  }
  return slot
}

export function assertNoClash(slot, others) {
  const clashes = clashesOf(slot, others)
  if (!clashes.length) return
  const first = clashes[0]
  throw new AppError(
    409,
    `${slotName(slot)} clashes with ${first.courseCode} ${typeName(first.slotType)} ${first.groupNumber}`,
  )
}

// Take one seat only if one is left, so the same final seat can't go to two students.
export async function takeSeat(slot, entry, session) {
  const taken = await Slot.updateOne(
    { _id: slot._id, $expr: { $lt: ['$assignedCount', '$maxCapacity'] } },
    { $inc: { assignedCount: 1 } },
    { session },
  )
  if (taken.modifiedCount !== 1) {
    throw new AppError(
      409,
      `${entry.course.code} ${typeName(slot.slotType)} ${slot.groupNumber} has no seats left`,
    )
  }
}

function freeSeat(slotId, session) {
  return Slot.updateOne(
    { _id: slotId, assignedCount: { $gt: 0 } },
    { $inc: { assignedCount: -1 } },
    { session },
  )
}

// ---------------------------------------------------------------------------
// Req 76: assign a course's lecture, tutorial and lab slots
// ---------------------------------------------------------------------------

export async function assignSlots(user, studentId, courseId, body = {}, query = {}) {
  const ids = Array.isArray(body.slots) ? body.slots : body.slot ? [body.slot] : []
  if (!ids.length) {
    throw new AppError(400, 'Choose at least one slot', [
      { field: 'slots', message: 'Choose at least one slot' },
    ])
  }

  const assigned = await inTransaction(async (session) => {
    const { schedule, entry } = await loadContext(user, studentId, courseId, query, session)
    const slots = []
    for (const id of ids) slots.push(await loadSlotOfEntry(entry, id, session))

    // One of each type: none already assigned, none chosen twice.
    const existing = await Slot.find({ _id: { $in: entry.slots } })
      .session(session)
      .select('slotType groupNumber lectureGroup')
      .lean()
    for (const slot of slots) {
      const taken = existing.find((other) => other.slotType === slot.slotType)
      if (taken) {
        throw new AppError(
          409,
          `${entry.course.code} already has ${typeName(slot.slotType)} ${taken.groupNumber}. Change it instead`,
        )
      }
      if (slots.filter((other) => other.slotType === slot.slotType).length > 1) {
        throw new AppError(
          400,
          `Choose only one ${typeName(slot.slotType)} for ${entry.course.code}`,
          [{ field: 'slots', message: 'One slot of each type' }],
        )
      }
    }

    for (const slot of slots) {
      const conflict = lectureGroupConflict(slot, [
        ...existing,
        ...slots.filter((other) => other !== slot),
      ])
      if (conflict) throw new AppError(409, conflict)
    }

    // No overlap with the rest of the week, nor with each other.
    const others = await weekMeetings(schedule, [], session)
    for (const [index, slot] of slots.entries()) {
      assertNoClash(slot, others)
      others.push(
        ...slot.meetings.map((meeting) => ({
          courseCode: entry.course.code,
          slotType: slot.slotType,
          groupNumber: slot.groupNumber,
          meeting,
          index,
        })),
      )
    }

    for (const slot of slots) await takeSeat(slot, entry, session)
    entry.slots.push(...slots.map((slot) => slot._id))
    await schedule.save({ session })
    return slots
  })

  return {
    message: `${assigned.map(slotName).join(', ')} assigned`,
    data: await getOverview(user, studentId, query),
  }
}

// ---------------------------------------------------------------------------
// Req 77: change an assigned slot to another group of the same type
// ---------------------------------------------------------------------------

export async function changeSlot(user, studentId, courseId, slotId, body = {}, query = {}) {
  const result = await inTransaction(async (session) => {
    const { schedule, entry } = await loadContext(user, studentId, courseId, query, session)
    if (!isId(slotId) || !entry.slots.some((id) => same(id, slotId))) {
      throw new AppError(404, `That slot isn't assigned in ${entry.course.code}`)
    }
    const current = await Slot.findById(slotId).session(session).select(SLOT_FIELDS).lean()
    if (!current) throw new AppError(404, 'The assigned slot no longer exists')
    const replacement = await loadSlotOfEntry(entry, body.replacementSlot, session)
    if (replacement.slotType !== current.slotType) {
      throw new AppError(
        400,
        `Choose another ${typeName(current.slotType)} of ${entry.course.code}`,
        [{ field: 'replacementSlot', message: 'Same type as the current slot' }],
      )
    }
    if (same(replacement, current)) {
      throw new AppError(400, 'Choose a different group', [
        { field: 'replacementSlot', message: 'Choose a different group' },
      ])
    }

    const otherCourseSlots = await Slot.find({
      _id: { $in: entry.slots.filter((id) => !same(id, current)) },
    })
      .session(session)
      .select('slotType groupNumber lectureGroup')
      .lean()
    const conflict = lectureGroupConflict(replacement, otherCourseSlots)
    if (conflict) throw new AppError(409, conflict)

    // Compared with the week without the slot it replaces.
    assertNoClash(replacement, await weekMeetings(schedule, [current._id], session))
    await takeSeat(replacement, entry, session)
    await freeSeat(current._id, session)
    entry.slots = entry.slots.map((id) => (same(id, current) ? replacement._id : id))
    await schedule.save({ session })
    return { current, replacement }
  })

  return {
    message: `Changed ${slotName(result.current)} to ${slotName(result.replacement)}`,
    data: await getOverview(user, studentId, query),
  }
}

// ---------------------------------------------------------------------------
// Req 78: remove an assigned slot
// ---------------------------------------------------------------------------

export async function removeSlot(user, studentId, courseId, slotId, query = {}) {
  const removed = await inTransaction(async (session) => {
    const { schedule, entry } = await loadContext(user, studentId, courseId, query, session)
    if (!isId(slotId) || !entry.slots.some((id) => same(id, slotId))) {
      throw new AppError(404, `That slot isn't assigned in ${entry.course.code}`)
    }
    const slot = await Slot.findById(slotId).session(session).select('slotType groupNumber').lean()
    // Removing never adds an overlap; the seat is given back in the same transaction.
    entry.slots = entry.slots.filter((id) => !same(id, slotId))
    await freeSeat(slotId, session)
    await schedule.save({ session })
    return slot
  })

  return {
    message: removed ? `${slotName(removed)} removed` : 'Slot removed',
    data: await getOverview(user, studentId, query),
  }
}

// ---------------------------------------------------------------------------
// Sprint 3 feedback: clear every assigned slot of the draft in one go (for example
// after applying an auto-assign option), giving every seat back.
// ---------------------------------------------------------------------------

export async function clearSlots(user, studentId, query = {}) {
  const cleared = await inTransaction(async (session) => {
    const student = await loadStudent(studentId)
    assertCanAssign(user, student)
    const term = await resolveTerm(query?.term)
    const schedule = await loadDraft(student._id, term._id, session)
    const reason = blockedReason(schedule)
    if (reason) throw new AppError(409, reason)
    const slotIds = schedule.entries.flatMap((entry) => entry.slots)
    if (!slotIds.length) throw new AppError(409, 'No slots are assigned yet')
    for (const slotId of slotIds) await freeSeat(slotId, session)
    for (const entry of schedule.entries) entry.slots = []
    await schedule.save({ session })
    return slotIds.length
  })

  return {
    message: `Cleared ${cleared} slot${cleared === 1 ? '' : 's'}`,
    data: await getOverview(user, studentId, query),
  }
}
