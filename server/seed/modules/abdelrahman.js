import { SlotChangeRequest, StudentSchedule, ScheduleActivity, Slot } from '../../models/index.js'
import { SCHEDULE_ACTIVITY_ACTIONS } from '../../models/schedule-activity.model.js'

// Owner: Abdelrahman. Sprint 1 directory defaults plus Sprint 2 request/history
// fixtures. The base seed owns schedules and staff assignment references.
export default async function seed(base) {
  const students = [...base.users.advisingStudents, ...base.users.normalStudents]
  for (const student of students) {
    if (!student.accountStatus) {
      student.accountStatus = 'active'
      await student.save()
    }
  }

  const advisingStudents = base.users.advisingStudents
  const schedules = await StudentSchedule.find({
    student: { $in: advisingStudents.map((s) => s._id) },
  })
  for (const schedule of schedules) {
    const student = advisingStudents.find((item) => item._id.equals(schedule.student))
    if (!student) continue
    if (schedule.processedAt && schedule.processedBy) {
      const exists = await ScheduleActivity.exists({
        schedule: schedule._id,
        action: SCHEDULE_ACTIVITY_ACTIONS.PROCESSED,
      })
      if (!exists) {
        await ScheduleActivity.create({
          student: student._id,
          schedule: schedule._id,
          action: SCHEDULE_ACTIVITY_ACTIONS.PROCESSED,
          scheduleVersion: schedule.version,
          actor: schedule.processedBy,
          occurredAt: schedule.processedAt,
        })
      }
    }
    if (schedule.reopenedAt && schedule.reopenedBy) {
      const exists = await ScheduleActivity.exists({
        schedule: schedule._id,
        action: SCHEDULE_ACTIVITY_ACTIONS.REOPENED,
      })
      if (!exists) {
        await ScheduleActivity.create({
          student: student._id,
          schedule: schedule._id,
          action: SCHEDULE_ACTIVITY_ACTIONS.REOPENED,
          scheduleVersion: schedule.version,
          actor: schedule.reopenedBy,
          occurredAt: schedule.reopenedAt,
          reopeningReason: schedule.reopenReason,
        })
      }
    }
  }

  const reviewStudent = advisingStudents.find((student) => student.assignedAdvisor)
  const reviewSchedule = reviewStudent
    ? schedules.find(
        (schedule) =>
          schedule.student.equals(reviewStudent._id) && schedule.status === 'readyForStudentReview',
      )
    : null
  const entry = reviewSchedule?.entries?.[0]
  const currentSlot = entry?.slots?.[0]
  const slot = currentSlot ? await Slot.findById(currentSlot).lean() : null
  if (reviewStudent && reviewSchedule && entry && currentSlot && slot) {
    const exists = await SlotChangeRequest.exists({ student: reviewStudent._id })
    if (!exists) {
      await SlotChangeRequest.create({
        student: reviewStudent._id,
        advisor: reviewStudent.assignedAdvisor,
        schedule: reviewSchedule._id,
        term: reviewSchedule.term,
        course: entry.course,
        offering: entry.offering,
        slotType: slot.slotType,
        currentSlot,
        preferenceNote: 'Prefer an earlier group if a seat is available.',
        status: 'pending',
      })
    }
  }
}
