// Every model, imported from one place: import { User, Course } from '../models/index.js'
//
// Cross-field rules (email domain per role, required student fields, time order,
// capacity, grades per status) run in pre('validate') hooks, which run on
// doc.save() and doc.validate() but NOT on updateOne/findByIdAndUpdate. To change
// those fields, load the document, set the values, and save().
// The one exception is Slot.assignedCount: see slot.model.js.

export { default as AcademicRecord } from './academic-record.model.js'
export { default as AdvisorAvailability } from './advisor-availability.model.js'
export { default as Appointment } from './appointment.model.js'
export { default as CalendarConnection } from './calendar-connection.model.js'
export { default as Counter } from './counter.model.js'
export { default as Course } from './course.model.js'
export { default as CourseOffering } from './course-offering.model.js'
export { default as ElectivePreference } from './elective-preference.model.js'
export { default as ExitExamRequest } from './exit-exam-request.model.js'
export { default as ExtraHoursRequest } from './extra-hours-request.model.js'
export { default as GraduationPlan } from './graduation-plan.model.js'
export { default as MakeUpSession } from './make-up-session.model.js'
export { default as MandatoryRemovalRequest } from './mandatory-removal-request.model.js'
export { default as Notification } from './notification.model.js'
export { default as Otp } from './otp.model.js'
export { default as Payment } from './payment.model.js'
export { default as Preference } from './preference.model.js'
export { default as RecoveryPlan } from './recovery-plan.model.js'
export { default as ScheduleActivity } from './schedule-activity.model.js'
export { default as ScheduleTemplate } from './schedule-template.model.js'
export { default as Slot } from './slot.model.js'
export { default as SlotChangeRequest } from './slot-change-request.model.js'
export { default as StudentSchedule } from './student-schedule.model.js'
export { default as SwapRequest } from './swap-request.model.js'
export { default as Term } from './term.model.js'
export { default as User } from './user.model.js'
export { default as Wallet } from './wallet.model.js'
export { default as WalletTransaction } from './wallet-transaction.model.js'
