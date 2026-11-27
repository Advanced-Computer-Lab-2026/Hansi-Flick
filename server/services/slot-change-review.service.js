import mongoose from 'mongoose'
import {
  NOTIFICATION_TYPES,
  ROLES,
  SCHEDULE_STATUS,
  SLOT_CHANGE_STATUS,
  SLOT_TYPE_LABELS,
  meetingsClash,
} from '../constants/index.js'
import { Slot, SlotChangeRequest, StudentSchedule } from '../models/index.js'
import AppError from '../utils/app-error.js'
import { notify } from './notification.service.js'
import { lectureGroupConflict, PAIRED_TYPE } from './slot-lecture-group.js'

// Owner: Goda. Comparing and deciding an advising student's slot-change request
// (reqs 47, 48). Submitting is Nour's (40-42); the staff list is Abdelrahman's (43-46).

const { PENDING, APPROVED, REJECTED } = SLOT_CHANGE_STATUS
const DECISIONS = [APPROVED, REJECTED]
const SLOT_FIELDS = 'slotType groupNumber lectureGroup maxCapacity assignedCount meetings'

const isId = (value) => mongoose.isValidObjectId(value)
const same = (a, b) => String(a?._id ?? a) === String(b?._id ?? b)

async function inTransaction(work) {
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

// An Advisor works on their assigned students' requests; a Coordinator on all (req 43).
function assertCanReview(user, request) {
  if (user.role === ROLES.COORDINATOR) return
  const advisor = request.advisor ?? request.student?.assignedAdvisor
  if (user.role === ROLES.ADVISOR && advisor && same(advisor, user)) return
  throw new AppError(403, "Only the student's Advisor or a Coordinator can review this request")
}

function loadRequest(requestId, session = null) {
  if (!isId(requestId)) throw new AppError(404, 'Slot-change request not found')
  return SlotChangeRequest.findById(requestId)
    .session(session)
    .populate('student', 'fullName studentId email assignedAdvisor')
    .populate('course', 'code name creditHours')
    .populate('advisor', 'fullName email')
    .populate('decidedBy', 'fullName role')
}

// Every meeting of the student's other slots (all courses, except the slot being
// changed), labelled for the clash list.
function populateScheduleSlots(schedule, session = null) {
  return StudentSchedule.populate(schedule, [
    { path: 'entries.course', select: 'code name', options: { session } },
    { path: 'entries.slots', select: SLOT_FIELDS, options: { session } },
  ])
}

function otherMeetings(schedule, currentSlotIds) {
  return schedule.entries.flatMap((entry) =>
    entry.slots
      .filter((slot) => !currentSlotIds.some((id) => same(slot, id)))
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

const slotView = (slot) => ({
  _id: slot._id,
  slotType: slot.slotType,
  groupNumber: slot.groupNumber,
  lectureGroup: slot.lectureGroup ?? null,
  maxCapacity: slot.maxCapacity,
  assignedCount: slot.assignedCount,
  seatsLeft: Math.max(0, slot.maxCapacity - slot.assignedCount),
  meetings: slot.meetings,
})

function compareSlots(schedule, request, replacements) {
  const currentIds = [request.currentSlot, request.pairedCurrentSlot].filter(Boolean)
  const entry = schedule.entries.find((item) =>
    currentIds.every((id) => item.slots.some((slot) => same(slot, id))),
  )
  if (!entry)
    return { groupConflict: 'The current slots are no longer in the schedule', clashes: [] }

  const retained = entry.slots.filter((slot) => !currentIds.some((id) => same(slot, id)))
  const others = otherMeetings(schedule, currentIds)
  let groupConflict = null
  const clashes = replacements.flatMap((slot, index) => {
    const companion = replacements.filter((other) => !same(slot, other))
    const current = entry.slots.find((other) => same(other, currentIds[index]))
    groupConflict ??= lectureGroupConflict(slot, [...retained, ...companion], current)
    return clashesOf(slot, [
      ...others,
      ...companion.flatMap((other) =>
        other.meetings.map((meeting) => ({
          courseCode: entry.course.code,
          slotType: other.slotType,
          groupNumber: other.groupNumber,
          meeting,
        })),
      ),
    ])
  })
  return { groupConflict, clashes }
}

// ---------------------------------------------------------------------------
// Req 47: compare the current slot with the alternatives
// ---------------------------------------------------------------------------

export async function getReview(user, requestId) {
  const request = await loadRequest(requestId).lean()
  if (!request) throw new AppError(404, 'Slot-change request not found')
  assertCanReview(user, request)

  const [schedule, currentSlot, replacementSlot, pairedCurrentSlot, pairedReplacementSlot] =
    await Promise.all([
      StudentSchedule.findById(request.schedule).select('status version entries').lean(),
      Slot.findById(request.currentSlot).select(SLOT_FIELDS).lean(),
      request.replacementSlot
        ? Slot.findById(request.replacementSlot).select(SLOT_FIELDS).lean()
        : null,
      request.pairedCurrentSlot
        ? Slot.findById(request.pairedCurrentSlot).select(SLOT_FIELDS).lean()
        : null,
      request.pairedReplacementSlot
        ? Slot.findById(request.pairedReplacementSlot).select(SLOT_FIELDS).lean()
        : null,
    ])
  if (!schedule) throw new AppError(404, "The student's schedule no longer exists")

  // Every other group of the same type in the same offering (e.g. other tutorials).
  const candidates = await Slot.find({
    offering: request.offering,
    slotType: request.slotType,
    _id: { $ne: request.currentSlot },
  })
    .select(SLOT_FIELDS)
    .sort({ groupNumber: 1 })
    .lean()
  const populated = await populateScheduleSlots(schedule)
  const pairedCandidates = request.pairedCurrentSlot
    ? await Slot.find({
        offering: request.offering,
        slotType: PAIRED_TYPE[request.slotType],
        _id: { $ne: request.pairedCurrentSlot },
      })
        .select(SLOT_FIELDS)
        .lean()
    : []
  const pairedByGroup = new Map(pairedCandidates.map((slot) => [slot.groupNumber, slot]))
  const alternatives = candidates.flatMap((slot) => {
    const paired = pairedByGroup.get(slot.groupNumber)
    if (request.pairedCurrentSlot && !paired) return []
    const { clashes, groupConflict } = compareSlots(
      populated,
      request,
      paired ? [slot, paired] : [slot],
    )
    const view = slotView(slot)
    return [
      {
        ...view,
        pairedSlot: paired ? slotView(paired) : null,
        clashes,
        groupConflict,
        available:
          !groupConflict &&
          view.seatsLeft > 0 &&
          (!paired || paired.assignedCount < paired.maxCapacity) &&
          clashes.length === 0,
      },
    ]
  })
  const others = otherMeetings(
    populated,
    [request.currentSlot, request.pairedCurrentSlot].filter(Boolean),
  )

  return {
    request: {
      _id: request._id,
      status: request.status,
      slotType: request.slotType,
      preferenceNote: request.preferenceNote ?? null,
      responseNote: request.responseNote ?? null,
      decidedAt: request.decidedAt ?? null,
      decidedBy: request.decidedBy ?? null,
      createdAt: request.createdAt,
      student: request.student,
      advisor: request.advisor ?? null,
      course: request.course,
      history: request.history,
    },
    schedule: { _id: schedule._id, status: schedule.status, version: schedule.version },
    canDecide:
      request.status === PENDING && schedule.status === SCHEDULE_STATUS.READY_FOR_STUDENT_REVIEW,
    currentSlot: currentSlot
      ? { ...slotView(currentSlot), clashes: clashesOf(currentSlot, others) }
      : null,
    replacementSlot: replacementSlot ? slotView(replacementSlot) : null,
    pairedCurrentSlot: pairedCurrentSlot ? slotView(pairedCurrentSlot) : null,
    pairedReplacementSlot: pairedReplacementSlot ? slotView(pairedReplacementSlot) : null,
    alternatives,
  }
}

// ---------------------------------------------------------------------------
// Req 48: approve (with the exact replacement slot) or reject
// ---------------------------------------------------------------------------

function parseDecision(body = {}) {
  const errors = []
  if (!DECISIONS.includes(body.decision)) {
    errors.push({ field: 'decision', message: 'Choose approve or reject' })
  }
  const note = body.responseNote == null ? '' : body.responseNote
  if (typeof note !== 'string' || note.trim().length > 1000) {
    errors.push({
      field: 'responseNote',
      message: 'The note must be text of at most 1000 characters',
    })
  }
  if (body.decision === APPROVED && !isId(body.replacementSlot)) {
    errors.push({ field: 'replacementSlot', message: 'Choose the replacement slot' })
  }
  if (errors.length) throw new AppError(400, errors[0].message, errors)
  return {
    decision: body.decision,
    replacementSlot: body.replacementSlot,
    responseNote: typeof note === 'string' && note.trim() ? note.trim() : undefined,
  }
}

const label = (slot) => `${SLOT_TYPE_LABELS[slot.slotType]} ${slot.groupNumber}`

export async function decide(user, requestId, body) {
  const { decision, replacementSlot, responseNote } = parseDecision(body)

  const request = await inTransaction(async (session) => {
    // Checked again inside the transaction, right before anything changes.
    const request = await loadRequest(requestId, session)
    if (!request) throw new AppError(404, 'Slot-change request not found')
    assertCanReview(user, request)
    if (request.status !== PENDING) {
      throw new AppError(409, `This request was already ${request.status}`)
    }
    const schedule = await StudentSchedule.findById(request.schedule).session(session)
    if (!schedule) throw new AppError(404, "The student's schedule no longer exists")
    if (schedule.status !== SCHEDULE_STATUS.READY_FOR_STUDENT_REVIEW) {
      throw new AppError(409, 'The schedule is no longer ready for student review')
    }

    if (decision === APPROVED) {
      const entry = schedule.entries.find((item) =>
        item.slots.some((slot) => same(slot, request.currentSlot)),
      )
      if (!entry) throw new AppError(409, 'The current slot is no longer in the schedule')

      const replacement = await Slot.findById(replacementSlot).session(session).lean()
      if (
        !replacement ||
        !same(replacement.offering, request.offering) ||
        replacement.slotType !== request.slotType
      ) {
        throw new AppError(
          400,
          `Choose another ${SLOT_TYPE_LABELS[request.slotType].toLowerCase()} of the same course`,
          [{ field: 'replacementSlot', message: 'Not an alternative for this request' }],
        )
      }
      if (same(replacement, request.currentSlot)) {
        throw new AppError(400, 'The replacement must differ from the current slot', [
          { field: 'replacementSlot', message: 'Choose a different slot' },
        ])
      }

      const replacements = [replacement]
      const currentIds = [request.currentSlot]
      if (request.pairedCurrentSlot) {
        const paired = await Slot.findOne({
          offering: request.offering,
          slotType: PAIRED_TYPE[request.slotType],
          groupNumber: replacement.groupNumber,
          _id: { $ne: request.pairedCurrentSlot },
        })
          .session(session)
          .lean()
        if (!paired) throw new AppError(409, 'No matching replacement tutorial and lab pair exists')
        replacements.push(paired)
        currentIds.push(request.pairedCurrentSlot)
      }

      const populated = await populateScheduleSlots(schedule.toObject(), session)
      const { groupConflict, clashes } = compareSlots(populated, request, replacements)
      if (groupConflict) throw new AppError(409, groupConflict)
      if (clashes.length) {
        const first = clashes[0]
        throw new AppError(
          409,
          `The replacement clashes with ${first.courseCode} ${SLOT_TYPE_LABELS[first.slotType].toLowerCase()} ${first.groupNumber}`,
        )
      }

      const replacementsByCurrent = new Map()
      for (const [index, slot] of replacements.entries()) {
        const taken = await Slot.updateOne(
          { _id: slot._id, $expr: { $lt: ['$assignedCount', '$maxCapacity'] } },
          { $inc: { assignedCount: 1 } },
          { session },
        )
        if (taken.modifiedCount !== 1) throw new AppError(409, `${label(slot)} has no seats left`)
        await Slot.updateOne(
          { _id: currentIds[index], assignedCount: { $gt: 0 } },
          { $inc: { assignedCount: -1 } },
          { session },
        )
        replacementsByCurrent.set(String(currentIds[index]), slot._id)
      }

      entry.slots = entry.slots.map((slot) => replacementsByCurrent.get(String(slot)) ?? slot)
      // Stays Ready for Student Review; processing is a separate step (req 48).
      await schedule.save({ session })
      request.replacementSlot = replacement._id
      request.pairedReplacementSlot = replacements[1]?._id
    }

    request.decidedBy = user._id
    request.decidedAt = new Date()
    request.responseNote = responseNote
    request.changeStatus(decision, user, responseNote)
    await request.save({ session })
    return request
  })

  try {
    const course = request.course?.code ?? 'your course'
    await notify(
      request.student,
      NOTIFICATION_TYPES.SLOT_CHANGE_DECIDED,
      decision === APPROVED
        ? `Your slot-change request for ${course} was approved. Your schedule has the new ${request.pairedCurrentSlot ? 'slots' : 'slot'}.`
        : `Your slot-change request for ${course} was rejected.${responseNote ? ` Note: ${responseNote}` : ''}`,
      { link: '/my-schedule' },
    )
  } catch (error) {
    console.error('Could not send the slot-change notification:', error.message)
  }

  return getReview(user, request._id)
}
