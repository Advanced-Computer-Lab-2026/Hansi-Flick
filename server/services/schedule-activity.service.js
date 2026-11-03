import { SCHEDULE_ACTIVITY_ACTIONS } from '../constants/index.js'
import { ScheduleActivity } from '../models/index.js'

// Shared (agreed decision 9). Records one processing or reopening of an advising
// schedule for the activity history (reqs 123-126). Layal's process and reopen
// (reqs 81, 82) call it right after saving the schedule:
//   await recordScheduleActivity({ schedule, action: SCHEDULE_ACTIVITY_ACTIONS.REOPENED,
//                                  staff: req.user, reason })
// `staff` is the logged-in user; their name, email and role are copied as they are now.
// Pass `session` when the schedule change runs in a transaction.
export async function recordScheduleActivity({ schedule, action, staff, reason, session }) {
  const [entry] = await ScheduleActivity.create(
    [
      {
        student: schedule.student?._id ?? schedule.student,
        schedule: schedule._id,
        action,
        scheduleVersion: schedule.version,
        staff: { user: staff._id, fullName: staff.fullName, email: staff.email, role: staff.role },
        reason: action === SCHEDULE_ACTIVITY_ACTIONS.REOPENED ? reason : undefined,
      },
    ],
    { session },
  )
  return entry
}
