import { SCHEDULE_STATUS, SLOT_CHANGE_STATUS } from '../../constants/index.js'
import { Slot, SlotChangeRequest } from '../../models/index.js'

// Owner: Nour. Extra seed data for profile, notifications and student slot-change
// requests (reqs 4, 5, 40-42).
// Runs after seed/base.js; `base` holds everything base created (see the end of
// base.js): users, terms, courses, offerings, templates, schedules and wallets.
// Add only what your pages need that base doesn't already provide.
export default async function seed(base) {
  const student = base.users.advisingStudents.find((user) => user.fullName === 'Ali Samy')
  const schedule = base.schedules.find(
    (item) =>
      String(item.student) === String(student?._id) &&
      item.status === SCHEDULE_STATUS.READY_FOR_STUDENT_REVIEW,
  )

  if (!student || !schedule) {
    throw new Error("Nour slot-change seed requires Ali Samy's review-ready schedule")
  }

  const existingRequests = await SlotChangeRequest.find({
    student: student._id,
    term: schedule.term,
  })
    .select('currentSlot')
    .lean()
  const requestedSlots = new Set(existingRequests.map((request) => String(request.currentSlot)))
  const scheduleSlotIds = schedule.entries.flatMap((entry) => entry.slots)
  const availableSlots = await Slot.find({ _id: { $in: scheduleSlotIds } })
  const slot = availableSlots.find((item) => !requestedSlots.has(String(item._id)))

  if (!slot) throw new Error('Nour slot-change seed requires another assigned slot')

  const entry = schedule.entries.find((item) =>
    item.slots.some((slotId) => String(slotId) === String(slot._id)),
  )
  const submittedAt = new Date('2026-09-29T11:00:00.000Z')
  const withdrawnAt = new Date('2026-09-30T09:00:00.000Z')

  await SlotChangeRequest.create({
    student: student._id,
    term: schedule.term,
    schedule: schedule._id,
    course: entry.course,
    offering: entry.offering,
    slotType: slot.slotType,
    currentSlot: slot._id,
    preferenceNote: 'I no longer need this slot change.',
    advisor: student.assignedAdvisor,
    status: SLOT_CHANGE_STATUS.WITHDRAWN,
    history: [
      { status: SLOT_CHANGE_STATUS.PENDING, by: student._id, at: submittedAt },
      { status: SLOT_CHANGE_STATUS.WITHDRAWN, by: student._id, at: withdrawnAt },
    ],
    createdAt: submittedAt,
    updatedAt: withdrawnAt,
  })
}
