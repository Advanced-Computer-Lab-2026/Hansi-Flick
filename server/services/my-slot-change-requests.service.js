import mongoose from 'mongoose'
import {
  NOTIFICATION_TYPES,
  SCHEDULE_STATUS,
  SEASON_LABELS,
  SLOT_CHANGE_STATUS,
  SLOT_TYPES,
} from '../constants/index.js'
import { SlotChangeRequest, Term } from '../models/index.js'
import { loadSchedule } from './schedules.service.js'
import { notify } from './notification.service.js'
import AppError from '../utils/app-error.js'
import { PAIRED_TYPE } from './slot-lecture-group.js'

const requestPopulate = (query) =>
  query
    .populate('course', 'code name')
    .populate('currentSlot', 'slotType groupNumber meetings')
    .populate('replacementSlot', 'slotType groupNumber meetings')
    .populate('pairedCurrentSlot pairedReplacementSlot', 'slotType groupNumber meetings')
    .populate('decidedBy', 'fullName role')

export async function getMySlotChangeRequests(student) {
  const term = await Term.findCurrent()
  if (!term) throw new AppError(404, 'No academic term is configured')

  const [schedule, requests] = await Promise.all([
    loadSchedule(student._id, term._id),
    requestPopulate(SlotChangeRequest.find({ student: student._id }))
      .sort({ createdAt: -1 })
      .lean(),
  ])

  return {
    term: {
      _id: term._id,
      academicYear: term.academicYear,
      season: term.season,
      label: `${SEASON_LABELS[term.season]} ${term.academicYear}`,
      advisingDeadline: term.advisingDeadline,
    },
    schedule: schedule?.status === SCHEDULE_STATUS.READY_FOR_STUDENT_REVIEW ? schedule : null,
    requests,
  }
}

export async function submitSlotChangeRequest(student, input = {}) {
  const { courseId, slotType, currentSlotId, pairedCurrentSlotId, preferenceNote } = input

  if (
    !mongoose.isObjectIdOrHexString(courseId) ||
    !mongoose.isObjectIdOrHexString(currentSlotId) ||
    !Object.values(SLOT_TYPES).includes(slotType)
  ) {
    throw new AppError(400, 'Choose a valid course, component type and current slot')
  }

  if (preferenceNote !== undefined && typeof preferenceNote !== 'string') {
    throw new AppError(400, 'The preference note must be text')
  }

  const note = preferenceNote?.trim()
  if (note && note.length > 500) {
    throw new AppError(400, 'The preference note cannot exceed 500 characters')
  }

  const term = await Term.findCurrent()
  if (!term) throw new AppError(404, 'No academic term is configured')
  if (new Date() >= term.advisingDeadline) {
    throw new AppError(409, 'The advising deadline has passed')
  }

  const schedule = await loadSchedule(student._id, term._id)
  if (schedule?.status !== SCHEDULE_STATUS.READY_FOR_STUDENT_REVIEW) {
    throw new AppError(409, 'Your schedule is not ready for student review')
  }

  const entry = schedule.entries.find((item) => String(item.course?._id) === String(courseId))
  if (!entry) throw new AppError(400, 'The selected course is not in your schedule')

  const slot = entry.slots.find(
    (item) => String(item?._id) === String(currentSlotId) && item.slotType === slotType,
  )
  if (!slot) throw new AppError(400, 'The selected slot is not assigned to this course')
  const pairedSlot = entry.slots.find(
    (item) => String(item?._id) === pairedCurrentSlotId && item.slotType === PAIRED_TYPE[slotType],
  )
  if (pairedCurrentSlotId !== undefined && !pairedSlot) {
    throw new AppError(400, 'Choose the assigned tutorial and lab of the same course')
  }

  // One pending request per slot: a second one would ask for the same change twice.
  const alreadyPending = await SlotChangeRequest.exists({
    student: student._id,
    schedule: schedule._id,
    currentSlot: slot._id,
    status: SLOT_CHANGE_STATUS.PENDING,
  })
  if (alreadyPending) {
    throw new AppError(
      409,
      `You already have a pending request for this ${entry.course.code} slot. Withdraw it to ask again`,
    )
  }

  const request = await SlotChangeRequest.create({
    student: student._id,
    term: term._id,
    schedule: schedule._id,
    course: entry.course._id,
    offering: entry.offering._id,
    slotType,
    currentSlot: slot._id,
    pairedCurrentSlot: pairedSlot?._id,
    preferenceNote: note || undefined,
    advisor: student.assignedAdvisor,
    status: SLOT_CHANGE_STATUS.PENDING,
    history: [{ status: SLOT_CHANGE_STATUS.PENDING, by: student._id }],
  })

  if (request.advisor) {
    await notify(
      request.advisor,
      NOTIFICATION_TYPES.SLOT_CHANGE_SUBMITTED,
      `${student.fullName} submitted a slot-change request for ${entry.course.code}.`,
      { link: `/slot-change-requests/${request._id}` },
    )
  }

  return request
}

export async function withdrawSlotChangeRequest(student, requestId) {
  if (!mongoose.isObjectIdOrHexString(requestId)) {
    throw new AppError(400, 'Invalid slot-change request ID')
  }

  const request = await SlotChangeRequest.findOne({
    _id: requestId,
    student: student._id,
  })

  if (!request) throw new AppError(404, 'Slot-change request not found')
  if (request.status !== SLOT_CHANGE_STATUS.PENDING) {
    throw new AppError(409, 'Only pending requests can be withdrawn')
  }

  request.changeStatus(SLOT_CHANGE_STATUS.WITHDRAWN, student)
  await request.save()

  if (request.advisor) {
    await notify(
      request.advisor,
      NOTIFICATION_TYPES.SLOT_CHANGE_WITHDRAWN,
      `${student.fullName} withdrew a slot-change request.`,
      { link: `/slot-change-requests/${request._id}` },
    )
  }

  return request
}
