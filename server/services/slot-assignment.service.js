import mongoose from 'mongoose'
import {
  ROLES,
  SCHEDULE_STATUS,
  SCHEDULE_STATUS_LABELS,
  SLOT_TYPES,
  meetingsClash,
} from '../constants/index.js'
import { Slot, StudentSchedule, User } from '../models/index.js'
import AppError from '../utils/app-error.js'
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

const SLOT_FIELDS = 'offering slotType groupNumber lectureGroup maxCapacity assignedCount meetings'
const TYPE_ORDER = [SLOT_TYPES.LECTURE, SLOT_TYPES.TUTORIAL, SLOT_TYPES.LAB]
const HOURS_FIELD = {
  [SLOT_TYPES.LECTURE]: 'lectureHours',
  [SLOT_TYPES.TUTORIAL]: 'tutorialHours',
  [SLOT_TYPES.LAB]: 'labHours',
}

const isId = (value) => mongoose.isValidObjectId(value)
const same = (a, b) => String(a?._id ?? a) === String(b?._id ?? b)

// The slot types a course needs: the ones it has hours for.
const requiredTypes = (course) => TYPE_ORDER.filter((type) => course[HOURS_FIELD[type]] > 0)

// ---------------------------------------------------------------------------
// Loading and access
// ---------------------------------------------------------------------------

async function loadStudent(studentId) {
  if (!isId(studentId)) throw new AppError(404, 'Advising student not found')
  const student = await User.findOne({ _id: studentId, role: ROLES.ADVISING_STUDENT })
    .select('fullName studentId major currentSemester assignedAdvisor')
    .populate('assignedAdvisor', 'fullName')
    .lean()
  if (!student) throw new AppError(404, 'Advising student not found')
  return student
}

function assertCanAssign(user, student) {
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

function loadDraft(studentId, termId, session = null) {
  return StudentSchedule.findOne({ student: studentId, term: termId })
    .session(session)
    .populate('entries.course', 'code name creditHours lectureHours tutorialHours labHours')
    .populate('entries.offering', 'instructors publicationStatus')
}

// Why slots can't be changed now, or null.
function blockedReason(schedule) {
  if (!schedule) return 'This student has no schedule for this term yet'
  if (schedule.status !== SCHEDULE_STATUS.DRAFT) {
    return `The schedule is ${SCHEDULE_STATUS_LABELS[schedule.status].toLowerCase()}, so slots change through slot-change requests`
  }
  return null
}

// ---------------------------------------------------------------------------
// Clashes
// ---------------------------------------------------------------------------

// Every meeting of the student's assigned slots, labelled, except the ones listed.
async function weekMeetings(schedule, exceptSlotIds = [], session = null) {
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

  const groups = await Promise.all(
    TYPE_ORDER.filter(
      (type) => required.includes(type) || offeringSlots.some((slot) => slot.slotType === type),
    ).map(async (type) => {
      const current = offeringSlots.find(
        (slot) => slot.slotType === type && entry.slots.some((id) => same(id, slot)),
      )
      // A slot is compared with the rest of the week, leaving out the one it would replace.
      const others = await weekMeetings(schedule, current ? [current._id] : [])
      return {
        slotType: type,
        required: required.includes(type),
        assignedSlot: current?._id ?? null,
        slots: offeringSlots
          .filter((slot) => slot.slotType === type)
          .map((slot) => {
            const isAssigned = Boolean(current && same(current, slot))
            const clashes = isAssigned ? [] : clashesOf(slot, others)
            const view = slotView(slot)
            return {
              ...view,
              clashes,
              assigned: isAssigned,
              available: !isAssigned && view.seatsLeft > 0 && clashes.length === 0,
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
