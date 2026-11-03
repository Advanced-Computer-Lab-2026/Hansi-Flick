import { ScheduleActivity } from '../models/index.js'

// Schedule processing code can call this helper after a successful process or
// reopen. Keeping the write in one place makes the history append-only and
// prevents pages from reconstructing staff actions from mutable schedule fields.
export async function recordScheduleActivity({
  student,
  schedule,
  action,
  actor,
  occurredAt = new Date(),
  reopeningReason,
}) {
  return ScheduleActivity.create({
    student: student?._id ?? student,
    schedule: schedule?._id ?? schedule,
    action,
    scheduleVersion: schedule.version,
    actor: actor?._id ?? actor,
    occurredAt,
    reopeningReason,
  })
}
