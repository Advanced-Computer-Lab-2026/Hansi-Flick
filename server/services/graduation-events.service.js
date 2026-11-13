import mongoose from 'mongoose'
import { ACCOUNT_STATUS, NOTIFICATION_TYPES, ROLES } from '../constants/index.js'
import { User } from '../models/index.js'
import { notify } from './notification.service.js'

// Persist the transition and its notifications together. A failed notification
// must not leave a saved decision that the caller believes failed.
export async function saveWithGraduationEvent(
  document,
  { submitted = false, exitExam = false, message },
) {
  await mongoose.connection.transaction(async (session) => {
    await document.save({ session })
    const recipients = submitted
      ? await User.find({ role: ROLES.COORDINATOR, accountStatus: ACCOUNT_STATUS.ACTIVE })
          .select('_id')
          .session(session)
      : [document.student, exitExam ? document.requestedBy : document.createdBy]
    const type = submitted
      ? NOTIFICATION_TYPES.ACTION_REQUIRED
      : exitExam
        ? NOTIFICATION_TYPES.EXIT_EXAM_DECIDED
        : NOTIFICATION_TYPES.GRADUATION_PLAN_DECIDED
    for (const recipient of recipients) {
      const studentRecipient = String(recipient?._id ?? recipient) === String(document.student)
      await notify(recipient, type, message, {
        session,
        link: exitExam
          ? '/exit-exams'
          : studentRecipient
            ? '/graduation-plan'
            : '/graduation-plans',
      })
    }
  })
}
