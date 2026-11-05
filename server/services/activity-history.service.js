import { SCHEDULE_ACTIVITY_ACTIONS } from '../constants/index.js'
import { ScheduleActivity } from '../models/index.js'

// Schedule processing code can call this helper after a successful process or
// reopen. Keeping the write in one place makes the history append-only and
// prevents pages from reconstructing staff actions from mutable schedule fields.
export async function recordScheduleActivity({
  student,
  schedule,
  action,
  staff,
  reason,
}) {
  return ScheduleActivity.create({
    student: student?._id ?? student,
    schedule: schedule?._id ?? schedule,
    action,
    scheduleVersion: schedule.version,
    staff: {
      user: staff?._id ?? staff,
      fullName: staff?.fullName,
      email: staff?.email,
      role: staff?.role,
    },
    ...(action === SCHEDULE_ACTIVITY_ACTIONS.REOPENED ? { reason } : {}),
  })
}
