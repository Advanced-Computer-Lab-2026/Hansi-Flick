import { NOTIFICATION_TYPES } from '../constants/index.js'
import { Notification } from '../models/index.js'

// Owner: Nour. Shared (agreed decision 10): every owner sends their own
// notifications by calling this at the moment the event happens, e.g.
//   await notify(request.student, NOTIFICATION_TYPES.EXTRA_HOURS_DECIDED,
//                'Your extra-hours request EH-0001 was approved', { link: '/extra-hours' })
// `user` is a user or their id. Nour may add email delivery here (req 118) without
// changing the signature.
const DEFAULT_TITLES = Object.freeze({
  [NOTIFICATION_TYPES.SWAP_OPENED]: 'New swap request',
  [NOTIFICATION_TYPES.SWAP_COMPLETED]: 'Swap completed',
  [NOTIFICATION_TYPES.SCHEDULE_READY_FOR_REVIEW]: 'Your schedule is ready for review',
  [NOTIFICATION_TYPES.SLOT_CHANGE_DECIDED]: 'Slot change decided',
  [NOTIFICATION_TYPES.SCHEDULE_PROCESSED]: 'Your schedule was processed',
  [NOTIFICATION_TYPES.SCHEDULE_REOPENED]: 'Your schedule was reopened',
  [NOTIFICATION_TYPES.EXTRA_HOURS_DECIDED]: 'Extra-hours request decided',
  [NOTIFICATION_TYPES.PAYMENT_COMPLETED]: 'Payment completed',
  [NOTIFICATION_TYPES.DEFERRED_CHARGE_CREATED]: 'Added to your next installment',
  [NOTIFICATION_TYPES.REFUND_ISSUED]: 'Refund issued',
  [NOTIFICATION_TYPES.GRADUATION_PLAN_DECIDED]: 'Graduation plan decided',
  [NOTIFICATION_TYPES.EXIT_EXAM_DECIDED]: 'Exit-exam request decided',
  [NOTIFICATION_TYPES.STUDENT_ASSIGNED]: 'New advising student',
  [NOTIFICATION_TYPES.SLOT_CHANGE_SUBMITTED]: 'New slot-change request',
  [NOTIFICATION_TYPES.SLOT_CHANGE_WITHDRAWN]: 'Slot-change request withdrawn',
  [NOTIFICATION_TYPES.ACTION_REQUIRED]: 'Action required',
  [NOTIFICATION_TYPES.DEADLINE_REMINDER]: 'Advising deadline reminder',
  [NOTIFICATION_TYPES.MAKE_UP_SCHEDULED]: 'Make-up session scheduled',
  [NOTIFICATION_TYPES.MAKE_UP_CANCELLED]: 'Make-up session cancelled',
  [NOTIFICATION_TYPES.APPOINTMENT_BOOKED]: 'Advising appointment booked',
  [NOTIFICATION_TYPES.APPOINTMENT_CANCELLED]: 'Advising appointment cancelled',
  [NOTIFICATION_TYPES.APPOINTMENT_COMPLETED]: 'Advising meeting done',
  [NOTIFICATION_TYPES.APPOINTMENT_REMINDER]: 'Advising appointment reminder',
  [NOTIFICATION_TYPES.RECOVERY_PLAN_CREATED]: 'New recovery plan',
  [NOTIFICATION_TYPES.RECOVERY_PLAN_ACCEPTED]: 'Recovery plan accepted',
  [NOTIFICATION_TYPES.RECOVERY_PLAN_OFF_TRACK]: 'Recovery plan off track',
})

export async function notify(user, type, message, { title, link, session } = {}) {
  const [notification] = await Notification.create(
    [
      {
        user: user?._id ?? user,
        type,
        title: title ?? DEFAULT_TITLES[type] ?? 'Update',
        message,
        link,
      },
    ],
    { session },
  )
  return notification
}
