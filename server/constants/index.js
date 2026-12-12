// Shared constants. This file is mirrored exactly in client/src/constants/index.js:
// change both together (shared file, ask Goda).
// Use the keys in code (ROLES.COORDINATOR), never the raw string values.

// ---------------------------------------------------------------------------
// Users
// ---------------------------------------------------------------------------

export const ROLES = Object.freeze({
  NORMAL_STUDENT: 'normalStudent',
  ADVISING_STUDENT: 'advisingStudent',
  ADVISOR: 'advisor',
  COORDINATOR: 'coordinator',
  ADMINISTRATOR: 'administrator',
})

export const STUDENT_ROLES = Object.freeze([ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT])
export const STAFF_ROLES = Object.freeze([ROLES.ADVISOR, ROLES.COORDINATOR, ROLES.ADMINISTRATOR])

export const STUDENT_TYPES = Object.freeze({
  NORMAL: 'normal',
  ADVISING: 'advising',
})

export const MAJORS = Object.freeze({
  CSEN: 'CSEN',
  DMET: 'DMET',
  UNDECLARED: 'undeclared',
})

export const FACULTIES = Object.freeze({
  MET: 'MET',
})

export const ACADEMIC_STANDING = Object.freeze({
  GOOD: 'good',
  PROBATION: 'probation',
})

export const ACCOUNT_STATUS = Object.freeze({
  ACTIVE: 'active',
  INACTIVE: 'inactive',
})

export const EMAIL_DOMAINS = Object.freeze({
  STAFF: '@guc.edu.eg',
  STUDENT: '@student.guc.edu.eg',
})

// The sheet writes "XX-XXXX" but its example is 64-12345, so accept 4 or 5 digits.
export const STUDENT_ID_PATTERN = /^\d{2}-\d{4,5}$/

// ---------------------------------------------------------------------------
// Academics
// ---------------------------------------------------------------------------

export const COURSE_TYPES = Object.freeze({
  CORE: 'core',
  ELECTIVE: 'elective',
  HUMA: 'huma',
})

export const SEASONS = Object.freeze({
  WINTER: 'winter',
  SPRING: 'spring',
  SUMMER: 'summer',
})

// Transcript seasons (req 55): the three terms plus the two makeup rounds.
export const RECORD_SEASONS = Object.freeze({
  ...SEASONS,
  FIRST_MAKEUP: 'firstMakeup',
  SECOND_MAKEUP: 'secondMakeup',
})

export const COURSE_RECORD_STATUS = Object.freeze({
  PASSED: 'passed',
  FAILED: 'failed',
  CURRENT: 'current',
  UNATTENDED: 'unattended',
})

// GUC letter grades and their numeric values, for transcript display (req 55).
export const GRADE_SCALE = Object.freeze([
  Object.freeze({ letter: 'A+', value: 0.7 }),
  Object.freeze({ letter: 'A', value: 1.0 }),
  Object.freeze({ letter: 'A-', value: 1.3 }),
  Object.freeze({ letter: 'B+', value: 1.7 }),
  Object.freeze({ letter: 'B', value: 2.0 }),
  Object.freeze({ letter: 'B-', value: 2.3 }),
  Object.freeze({ letter: 'C+', value: 2.7 }),
  Object.freeze({ letter: 'C', value: 3.0 }),
  Object.freeze({ letter: 'C-', value: 3.3 }),
  Object.freeze({ letter: 'D+', value: 3.7 }),
  Object.freeze({ letter: 'D', value: 4.0 }),
  Object.freeze({ letter: 'F', value: 5.0 }),
])

// GUC (German) scale: lower is better. Probation is GPA 3.70 or above (req 59).
export const GPA_SCALE = Object.freeze({ BEST: 0.7, WORST: 5.0 })
export const PROBATION_GPA_THRESHOLD = 3.7

// Standard credit-hour allowance by semester (req 59). The sheet defines no
// allowance for semesters 1-2, so getCreditAllowance returns null there.
export const CREDIT_ALLOWANCE = Object.freeze([
  Object.freeze({ fromSemester: 3, toSemester: 4, hours: 34 }),
  Object.freeze({ fromSemester: 5, toSemester: 6, hours: 30 }),
  Object.freeze({ fromSemester: 7, toSemester: 7, hours: 28 }),
  Object.freeze({ fromSemester: 8, toSemester: Infinity, hours: 24 }),
])
export const PROBATION_ALLOWANCE_REDUCTION = 0.25
export const MAX_TOTAL_CREDIT_HOURS = 34

export function getCreditAllowance(semester, academicStanding) {
  const tier = CREDIT_ALLOWANCE.find(
    ({ fromSemester, toSemester }) => semester >= fromSemester && semester <= toSemester,
  )
  if (!tier) return null
  if (academicStanding === ACADEMIC_STANDING.PROBATION) {
    return Math.ceil(tier.hours * (1 - PROBATION_ALLOWANCE_REDUCTION))
  }
  return tier.hours
}

// ---------------------------------------------------------------------------
// Scheduling
// ---------------------------------------------------------------------------

export const SLOT_TYPES = Object.freeze({
  LECTURE: 'lecture',
  TUTORIAL: 'tutorial',
  LAB: 'lab',
})

// GUC week: Saturday to Thursday, Friday off.
export const DAYS = Object.freeze({
  SATURDAY: 'saturday',
  SUNDAY: 'sunday',
  MONDAY: 'monday',
  TUESDAY: 'tuesday',
  WEDNESDAY: 'wednesday',
  THURSDAY: 'thursday',
})
export const DAY_ORDER = Object.freeze(Object.values(DAYS))

// The five daily GUC slots. Every lecture, tutorial and lab meeting is exactly one
// of these 90-minute slots. Times are "HH:mm".
export const TIME_SLOTS = Object.freeze([
  Object.freeze({ number: 1, startTime: '08:15', endTime: '09:45' }),
  Object.freeze({ number: 2, startTime: '10:00', endTime: '11:30' }),
  Object.freeze({ number: 3, startTime: '11:45', endTime: '13:15' }),
  Object.freeze({ number: 4, startTime: '13:45', endTime: '15:15' }),
  Object.freeze({ number: 5, startTime: '15:45', endTime: '17:15' }),
])
export const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/

// Times are stored as 24-hour "HH:mm" but always shown in 12-hour form, as the
// product manager asked: formatTime('13:45') -> '1:45 PM'. Anything that isn't
// "HH:mm" is returned unchanged.
export const formatTime = (time) => {
  if (typeof time !== 'string' || !TIME_PATTERN.test(time)) return time
  const [hours, minutes] = time.split(':').map(Number)
  return `${hours % 12 || 12}:${String(minutes).padStart(2, '0')} ${hours < 12 ? 'AM' : 'PM'}`
}

// formatTimeRange('08:15', '09:45') -> '8:15 AM–9:45 AM'
export const formatTimeRange = (startTime, endTime) =>
  `${formatTime(startTime)}–${formatTime(endTime)}`

// How often a group's meeting happens. A lecture, tutorial or lab group can have
// several meetings; a student who picks the group attends all of them.
export const MEETING_FREQUENCIES = Object.freeze({
  WEEKLY: 'weekly',
  BIWEEKLY: 'biweekly',
})

// Calendars a student can sync their processed schedule to (req 116).
export const CALENDAR_PROVIDERS = Object.freeze({
  GOOGLE: 'google',
})

// The university's time zone: calendar events and term dates use Cairo time.
export const UNIVERSITY_TIME_ZONE = 'Africa/Cairo'

// Which weeks an every-other-week meeting falls in, as on the GUC timetable: the
// first week of the academic calendar is odd.
export const MEETING_WEEKS = Object.freeze({
  ODD: 'odd',
  EVEN: 'even',
})

// How many meetings a lecture, tutorial or lab part usually has: one per 2 hours,
// rounded up (3 lecture hours -> 2 lectures). Only a suggestion for forms: per the
// product manager, the instructor decides which meetings are weekly or every other
// week, and some courses differ, so the hours never block a timetable.
export const suggestedMeetingCount = (hours) => Math.ceil((hours ?? 0) / 2)

// The weeks a meeting happens in: null for weekly (every week), else odd or even.
const meetingWeeks = (meeting) =>
  meeting.frequency === MEETING_FREQUENCIES.BIWEEKLY ? (meeting.weeks ?? MEETING_WEEKS.ODD) : null

// Whether two class meetings can't both be attended: same day, overlapping times,
// and at least one week in common. An odd-week and an even-week meeting alternate,
// so they never clash.
export const meetingsClash = (a, b) => {
  if (a.day !== b.day || !(a.startTime < b.endTime && b.startTime < a.endTime)) return false
  const aWeeks = meetingWeeks(a)
  const bWeeks = meetingWeeks(b)
  return aWeeks === null || bWeeks === null || aWeeks === bWeeks
}

export const PUBLICATION_STATUS = Object.freeze({
  DRAFT: 'draft',
  PUBLISHED: 'published',
})

// The stored lifecycle of a StudentSchedule. Workflow statuses below are derived from
// this plus related requests; "reopened" is a draft with reopenedAt set (req 82).
export const SCHEDULE_STATUS = Object.freeze({
  DRAFT: 'draft',
  READY_FOR_STUDENT_REVIEW: 'readyForStudentReview',
  PROCESSED: 'processed',
})

// Scheduling-preference categories the student ranks by priority (req 57).
// Electives: the curriculum has Elective I and II in semesters 9 and 10, so a
// student in those semesters takes 2 electives. Normal students rank the
// published electives; the coordinator's assignment gives each student 2 of
// their choices (by GPA, then name), skipping full or clashing ones.
export const ELECTIVE_SEMESTERS = Object.freeze([9, 10])
export const ELECTIVES_PER_SEMESTER = 2

// Who an elective offering is open to unless the administrator changes it.
export const DEFAULT_ELECTIVE_GROUPS = Object.freeze(
  ['CSEN', 'DMET'].flatMap((major) => ELECTIVE_SEMESTERS.map((semester) => ({ major, semester }))),
)

export const ELECTIVE_STATUS = Object.freeze({
  PENDING: 'pending',
  ASSIGNED: 'assigned',
  PARTIAL: 'partial',
  UNASSIGNED: 'unassigned',
})

export const PREFERENCE_CATEGORIES = Object.freeze({
  PREFERRED_DAYS: 'preferredDays',
  AVOIDED_DAYS: 'avoidedDays',
  PREFERRED_TIME_RANGES: 'preferredTimeRanges',
  AVOIDED_TIME_RANGES: 'avoidedTimeRanges',
  PREFERRED_GROUPS: 'preferredGroups',
  DESIRED_DAYS_OFF: 'desiredDaysOff',
})

// Workflow statuses are derived from completed actions (req 6, 59), never set by hand.
export const NORMAL_WORKFLOW_STATUS = Object.freeze({
  SCHEDULE_ASSIGNED: 'scheduleAssigned',
  SWAP_REQUEST_OPEN: 'swapRequestOpen',
  SWAP_COMPLETED: 'swapCompleted',
  SWAP_WITHDRAWN: 'swapWithdrawn',
  SWAP_EXPIRED: 'swapExpired',
})

export const ADVISING_WORKFLOW_STATUS = Object.freeze({
  NOT_STARTED: 'notStarted',
  DRAFT: 'draft',
  READY_FOR_STUDENT_REVIEW: 'readyForStudentReview',
  CHANGE_REQUEST_PENDING: 'changeRequestPending',
  PENDING_APPROVAL: 'pendingApproval',
  AWAITING_PAYMENT_CHOICE: 'awaitingPaymentChoice',
  DEFERRED_TO_NEXT_INSTALLMENT: 'deferredToNextInstallment',
  READY_TO_PROCESS: 'readyToProcess',
  PROCESSED: 'processed',
  REOPENED: 'reopened',
})

export const ADVISING_REASONS = Object.freeze({
  PROBATION: 'probation',
  MORE_THAN_TWO_FAILED: 'moreThanTwoFailed',
  UNATTENDED_COURSES: 'unattendedCourses',
  UNDECLARED_MAJOR: 'undeclaredMajor',
  TRANSFER: 'transfer',
})

// ---------------------------------------------------------------------------
// Notifications and wallet
// ---------------------------------------------------------------------------

// Every event in reqs 5, 117, 119, 120 and 121, plus the Sprint 3 extra features.
export const NOTIFICATION_TYPES = Object.freeze({
  GENERAL: 'general',
  ELECTIVES_ASSIGNED: 'electivesAssigned',
  // Students (req 117)
  SWAP_OPENED: 'swapOpened',
  SWAP_COMPLETED: 'swapCompleted',
  SCHEDULE_READY_FOR_REVIEW: 'scheduleReadyForReview',
  SLOT_CHANGE_DECIDED: 'slotChangeDecided',
  SCHEDULE_PROCESSED: 'scheduleProcessed',
  SCHEDULE_REOPENED: 'scheduleReopened',
  EXTRA_HOURS_DECIDED: 'extraHoursDecided',
  PAYMENT_COMPLETED: 'paymentCompleted',
  DEFERRED_CHARGE_CREATED: 'deferredChargeCreated',
  REFUND_ISSUED: 'refundIssued',
  GRADUATION_PLAN_DECIDED: 'graduationPlanDecided',
  EXIT_EXAM_DECIDED: 'exitExamDecided',
  // Advisors (req 119)
  STUDENT_ASSIGNED: 'studentAssigned',
  SLOT_CHANGE_SUBMITTED: 'slotChangeSubmitted',
  SLOT_CHANGE_WITHDRAWN: 'slotChangeWithdrawn',
  // Coordinators (req 120)
  ACTION_REQUIRED: 'actionRequired',
  // Advisors and coordinators (req 121)
  DEADLINE_REMINDER: 'deadlineReminder',
  // Sprint 3 extra features
  MAKE_UP_SCHEDULED: 'makeUpScheduled',
  MAKE_UP_CANCELLED: 'makeUpCancelled',
  APPOINTMENT_BOOKED: 'appointmentBooked',
  APPOINTMENT_CANCELLED: 'appointmentCancelled',
  APPOINTMENT_COMPLETED: 'appointmentCompleted',
  APPOINTMENT_REMINDER: 'appointmentReminder',
  RECOVERY_PLAN_CREATED: 'recoveryPlanCreated',
  RECOVERY_PLAN_ACCEPTED: 'recoveryPlanAccepted',
  RECOVERY_PLAN_OFF_TRACK: 'recoveryPlanOffTrack',
})

export const TRANSACTION_TYPES = Object.freeze({
  REFUND_CREDIT: 'refundCredit',
  PAYMENT_DEBIT: 'paymentDebit',
})

// ---------------------------------------------------------------------------
// Sprint 2 requests (statuses fixed by the requirements sheet where it names them)
// ---------------------------------------------------------------------------

// Whole-schedule swap requests, normal students (reqs 35-39).
export const SWAP_REQUEST_STATUS = Object.freeze({
  OPEN: 'open',
  COMPLETED: 'completed',
  WITHDRAWN: 'withdrawn',
  EXPIRED: 'expired',
})

// Slot-change requests, advising students (reqs 40-48).
export const SLOT_CHANGE_STATUS = Object.freeze({
  PENDING: 'pending',
  APPROVED: 'approved',
  REJECTED: 'rejected',
  WITHDRAWN: 'withdrawn',
})

// Coordinator decisions on mandatory-course removal and exit-exam requests
// (reqs 64-69, 108-109, 115).
export const REQUEST_DECISION = Object.freeze({
  PENDING: 'pending',
  APPROVED: 'approved',
  REJECTED: 'rejected',
})

// Why an Advisor asks to remove a mandatory course (req 64).
export const MANDATORY_REMOVAL_REASONS = Object.freeze({
  MAKEUP_ELIGIBILITY: 'makeupEligibility',
  COMPLETED_OVER_157_HOURS: 'completedOver157Hours',
  RESTRICTED_PAIR: 'restrictedPair',
})

// Extra-hours request: the Coordinator's decision (reqs 83-87, 96) and, once
// approved, how it is settled (reqs 88-102). Two fields, so each owner sets only one.
export const EXTRA_HOURS_DECISION = Object.freeze({
  PENDING: 'pending',
  APPROVED: 'approved',
  REJECTED: 'rejected',
  WITHDRAWN: 'withdrawn',
})

export const SETTLEMENT_STATUS = Object.freeze({
  AWAITING_PAYMENT_CHOICE: 'awaitingPaymentChoice',
  PAID: 'paid',
  DEFERRED_TO_NEXT_INSTALLMENT: 'deferredToNextInstallment',
  FAILED: 'failed',
  CANCELLED: 'cancelled',
  REFUNDED: 'refunded',
})

// Pay now, or add the amount to the next university installment (req 90).
export const SETTLEMENT_OPTIONS = Object.freeze({
  PAY_NOW: 'payNow',
  NEXT_INSTALLMENT: 'nextInstallment',
})

// How a "pay now" payment is made (req 91).
export const PAYMENT_METHODS = Object.freeze({
  WALLET: 'wallet',
  GATEWAY: 'gateway',
})

// One Payment record per attempt (pay now) or per deferred charge (req 92).
// Pay now: pending -> paid | failed | cancelled; paid -> refunded (req 102).
// Deferred charge: outstanding -> cancelled (req 102).
export const PAYMENT_STATUS = Object.freeze({
  PENDING: 'pending',
  PAID: 'paid',
  FAILED: 'failed',
  CANCELLED: 'cancelled',
  REFUNDED: 'refunded',
  OUTSTANDING: 'outstanding',
})

// EGP per credit hour (req 83). Saved on each request line when it is submitted,
// so a later price change never alters an existing request or receipt.
export const EXTRA_HOUR_PRICES = Object.freeze({
  REPEATED_COURSE: 1000,
  NEW_COURSE: 800,
})

// Readable reference numbers (reqs 84, 99), e.g. EH-0001 and DEF-0001.
export const REFERENCE_PREFIXES = Object.freeze({
  EXTRA_HOURS_REQUEST: 'EH',
  DEFERRED_CHARGE: 'DEF',
  WALLET_PAYMENT: 'WAL',
  MAKE_UP_SESSION: 'MU',
  APPOINTMENT: 'AP',
  RECOVERY_PLAN: 'RP',
})

// Graduation plans (reqs 103-114). Rejection returns the plan to a private draft
// (req 113), so "rejected" is kept only in the plan's history.
export const GRADUATION_PLAN_STATUS = Object.freeze({
  DRAFT: 'draft',
  SUBMITTED: 'submitted',
  ACCEPTED: 'accepted',
})

// Schedule activity history (reqs 123-126): recorded automatically.
export const SCHEDULE_ACTIVITY_ACTIONS = Object.freeze({
  PROCESSED: 'processed',
  REOPENED: 'reopened',
})

// ---------------------------------------------------------------------------
// Sprint 3 extra features
// ---------------------------------------------------------------------------

// Make-up or extra session booked by the Coordinator for one group (feature 2).
export const MAKE_UP_SESSION_STATUS = Object.freeze({
  SCHEDULED: 'scheduled',
  CANCELLED: 'cancelled',
})

// Advising appointment between an advising student and their own Advisor (feature 3).
export const APPOINTMENT_STATUS = Object.freeze({
  BOOKED: 'booked',
  CANCELLED: 'cancelled',
  COMPLETED: 'completed',
})

export const APPOINTMENT_TOPICS = Object.freeze({
  SCHEDULE: 'schedule',
  PROBATION: 'probation',
  GRADUATION: 'graduation',
  EXTRA_HOURS: 'extraHours',
  OTHER: 'other',
})

// Lengths an Advisor can split their weekly meeting times into, in minutes.
// Reminders sent before a booked appointment, to the student and the Advisor.
export const APPOINTMENT_REMINDERS = Object.freeze({ DAY: 'day', HOUR: 'hour' })

export const APPOINTMENT_LENGTHS = Object.freeze([15, 20, 30, 45, 60])

// Probation recovery plan (feature 5). `status` is the plan's lifecycle; `progress`
// is worked out from the grades and kept separate.
export const RECOVERY_PLAN_STATUS = Object.freeze({
  DRAFT: 'draft',
  ACTIVE: 'active',
  COMPLETED: 'completed',
  CANCELLED: 'cancelled',
})

export const RECOVERY_PLAN_PROGRESS = Object.freeze({
  NOT_STARTED: 'notStarted',
  ON_TRACK: 'onTrack',
  OFF_TRACK: 'offTrack',
})

// ---------------------------------------------------------------------------
// Display labels (sentence case)
// ---------------------------------------------------------------------------

export const ROLE_LABELS = Object.freeze({
  [ROLES.NORMAL_STUDENT]: 'Normal student',
  [ROLES.ADVISING_STUDENT]: 'Advising student',
  [ROLES.ADVISOR]: 'Advisor',
  [ROLES.COORDINATOR]: 'Coordinator',
  [ROLES.ADMINISTRATOR]: 'Administrator',
})

export const STUDENT_TYPE_LABELS = Object.freeze({
  [STUDENT_TYPES.NORMAL]: 'Normal',
  [STUDENT_TYPES.ADVISING]: 'Advising',
})

export const MAJOR_LABELS = Object.freeze({
  [MAJORS.CSEN]: 'Computer Science and Engineering',
  [MAJORS.DMET]: 'Digital Media Engineering and Technology',
  [MAJORS.UNDECLARED]: 'Undeclared',
})

export const FACULTY_LABELS = Object.freeze({
  [FACULTIES.MET]: 'Media Engineering and Technology',
})

export const ACADEMIC_STANDING_LABELS = Object.freeze({
  [ACADEMIC_STANDING.GOOD]: 'Good standing',
  [ACADEMIC_STANDING.PROBATION]: 'Probation',
})

export const ACCOUNT_STATUS_LABELS = Object.freeze({
  [ACCOUNT_STATUS.ACTIVE]: 'Active',
  [ACCOUNT_STATUS.INACTIVE]: 'Inactive',
})

export const COURSE_TYPE_LABELS = Object.freeze({
  [COURSE_TYPES.CORE]: 'Core',
  [COURSE_TYPES.ELECTIVE]: 'Elective',
  [COURSE_TYPES.HUMA]: 'Humanities',
})

export const SEASON_LABELS = Object.freeze({
  [RECORD_SEASONS.WINTER]: 'Winter',
  [RECORD_SEASONS.SPRING]: 'Spring',
  [RECORD_SEASONS.SUMMER]: 'Summer',
  [RECORD_SEASONS.FIRST_MAKEUP]: 'First makeup',
  [RECORD_SEASONS.SECOND_MAKEUP]: 'Second makeup',
})

export const COURSE_RECORD_STATUS_LABELS = Object.freeze({
  [COURSE_RECORD_STATUS.PASSED]: 'Passed',
  [COURSE_RECORD_STATUS.FAILED]: 'Failed',
  [COURSE_RECORD_STATUS.CURRENT]: 'Current',
  [COURSE_RECORD_STATUS.UNATTENDED]: 'Unattended',
})

export const SLOT_TYPE_LABELS = Object.freeze({
  [SLOT_TYPES.LECTURE]: 'Lecture',
  [SLOT_TYPES.TUTORIAL]: 'Tutorial',
  [SLOT_TYPES.LAB]: 'Lab',
})

export const ELECTIVE_STATUS_LABELS = Object.freeze({
  [ELECTIVE_STATUS.PENDING]: 'Waiting for assignment',
  [ELECTIVE_STATUS.ASSIGNED]: 'Both electives assigned',
  [ELECTIVE_STATUS.PARTIAL]: 'One elective assigned',
  [ELECTIVE_STATUS.UNASSIGNED]: 'No elective could be assigned',
})

export const MEETING_FREQUENCY_LABELS = Object.freeze({
  [MEETING_FREQUENCIES.WEEKLY]: 'Weekly',
  [MEETING_FREQUENCIES.BIWEEKLY]: 'Every other week',
})

export const MEETING_WEEKS_LABELS = Object.freeze({
  [MEETING_WEEKS.ODD]: 'odd weeks',
  [MEETING_WEEKS.EVEN]: 'even weeks',
})

// "Weekly" or "Every other week, odd weeks".
export const meetingFrequencyLabel = (meeting) =>
  meeting.frequency === MEETING_FREQUENCIES.BIWEEKLY
    ? `${MEETING_FREQUENCY_LABELS[MEETING_FREQUENCIES.BIWEEKLY]}, ${MEETING_WEEKS_LABELS[meeting.weeks ?? MEETING_WEEKS.ODD]}`
    : MEETING_FREQUENCY_LABELS[MEETING_FREQUENCIES.WEEKLY]

export const DAY_LABELS = Object.freeze({
  [DAYS.SATURDAY]: 'Saturday',
  [DAYS.SUNDAY]: 'Sunday',
  [DAYS.MONDAY]: 'Monday',
  [DAYS.TUESDAY]: 'Tuesday',
  [DAYS.WEDNESDAY]: 'Wednesday',
  [DAYS.THURSDAY]: 'Thursday',
})

export const PUBLICATION_STATUS_LABELS = Object.freeze({
  [PUBLICATION_STATUS.DRAFT]: 'Draft',
  [PUBLICATION_STATUS.PUBLISHED]: 'Published',
})

export const SCHEDULE_STATUS_LABELS = Object.freeze({
  [SCHEDULE_STATUS.DRAFT]: 'Draft',
  [SCHEDULE_STATUS.READY_FOR_STUDENT_REVIEW]: 'Ready for student review',
  [SCHEDULE_STATUS.PROCESSED]: 'Processed',
})

export const PREFERENCE_CATEGORY_LABELS = Object.freeze({
  [PREFERENCE_CATEGORIES.PREFERRED_DAYS]: 'Preferred days',
  [PREFERENCE_CATEGORIES.AVOIDED_DAYS]: 'Avoided days',
  [PREFERENCE_CATEGORIES.PREFERRED_TIME_RANGES]: 'Preferred times',
  [PREFERENCE_CATEGORIES.AVOIDED_TIME_RANGES]: 'Avoided times',
  [PREFERENCE_CATEGORIES.PREFERRED_GROUPS]: 'Preferred groups',
  [PREFERENCE_CATEGORIES.DESIRED_DAYS_OFF]: 'Desired days off',
})

export const NORMAL_WORKFLOW_STATUS_LABELS = Object.freeze({
  [NORMAL_WORKFLOW_STATUS.SCHEDULE_ASSIGNED]: 'Schedule assigned',
  [NORMAL_WORKFLOW_STATUS.SWAP_REQUEST_OPEN]: 'Swap request open',
  [NORMAL_WORKFLOW_STATUS.SWAP_COMPLETED]: 'Swap completed',
  [NORMAL_WORKFLOW_STATUS.SWAP_WITHDRAWN]: 'Swap withdrawn',
  [NORMAL_WORKFLOW_STATUS.SWAP_EXPIRED]: 'Swap expired',
})

export const ADVISING_WORKFLOW_STATUS_LABELS = Object.freeze({
  [ADVISING_WORKFLOW_STATUS.NOT_STARTED]: 'Not started',
  [ADVISING_WORKFLOW_STATUS.DRAFT]: 'Draft',
  [ADVISING_WORKFLOW_STATUS.READY_FOR_STUDENT_REVIEW]: 'Ready for student review',
  [ADVISING_WORKFLOW_STATUS.CHANGE_REQUEST_PENDING]: 'Change request pending',
  [ADVISING_WORKFLOW_STATUS.PENDING_APPROVAL]: 'Pending approval',
  [ADVISING_WORKFLOW_STATUS.AWAITING_PAYMENT_CHOICE]: 'Awaiting payment choice',
  [ADVISING_WORKFLOW_STATUS.DEFERRED_TO_NEXT_INSTALLMENT]: 'Deferred to next installment',
  [ADVISING_WORKFLOW_STATUS.READY_TO_PROCESS]: 'Ready to process',
  [ADVISING_WORKFLOW_STATUS.PROCESSED]: 'Processed',
  [ADVISING_WORKFLOW_STATUS.REOPENED]: 'Reopened',
})

export const WORKFLOW_STATUS_LABELS = Object.freeze({
  ...NORMAL_WORKFLOW_STATUS_LABELS,
  ...ADVISING_WORKFLOW_STATUS_LABELS,
})

export const ADVISING_REASON_LABELS = Object.freeze({
  [ADVISING_REASONS.PROBATION]: 'Probation',
  [ADVISING_REASONS.MORE_THAN_TWO_FAILED]: 'More than two failed courses in a season',
  [ADVISING_REASONS.UNATTENDED_COURSES]: 'Unattended courses',
  [ADVISING_REASONS.UNDECLARED_MAJOR]: 'Undeclared major',
  [ADVISING_REASONS.TRANSFER]: 'Transfer from another major or university',
})

export const TRANSACTION_TYPE_LABELS = Object.freeze({
  [TRANSACTION_TYPES.REFUND_CREDIT]: 'Refund credit',
  [TRANSACTION_TYPES.PAYMENT_DEBIT]: 'Payment debit',
})

export const SWAP_REQUEST_STATUS_LABELS = Object.freeze({
  [SWAP_REQUEST_STATUS.OPEN]: 'Open',
  [SWAP_REQUEST_STATUS.COMPLETED]: 'Completed',
  [SWAP_REQUEST_STATUS.WITHDRAWN]: 'Withdrawn',
  [SWAP_REQUEST_STATUS.EXPIRED]: 'Expired',
})

export const SLOT_CHANGE_STATUS_LABELS = Object.freeze({
  [SLOT_CHANGE_STATUS.PENDING]: 'Pending',
  [SLOT_CHANGE_STATUS.APPROVED]: 'Approved',
  [SLOT_CHANGE_STATUS.REJECTED]: 'Rejected',
  [SLOT_CHANGE_STATUS.WITHDRAWN]: 'Withdrawn',
})

export const REQUEST_DECISION_LABELS = Object.freeze({
  [REQUEST_DECISION.PENDING]: 'Pending',
  [REQUEST_DECISION.APPROVED]: 'Approved',
  [REQUEST_DECISION.REJECTED]: 'Rejected',
})

export const MANDATORY_REMOVAL_REASON_LABELS = Object.freeze({
  [MANDATORY_REMOVAL_REASONS.MAKEUP_ELIGIBILITY]:
    'Incorrectly mandatory: first- or second-makeup eligibility',
  [MANDATORY_REMOVAL_REASONS.COMPLETED_OVER_157_HOURS]: 'Deferral: more than 157 hours completed',
  [MANDATORY_REMOVAL_REASONS.RESTRICTED_PAIR]:
    'Deferral: restricted CS, Math or Physics pair in the same term',
})

export const EXTRA_HOURS_DECISION_LABELS = Object.freeze({
  [EXTRA_HOURS_DECISION.PENDING]: 'Pending',
  [EXTRA_HOURS_DECISION.APPROVED]: 'Approved',
  [EXTRA_HOURS_DECISION.REJECTED]: 'Rejected',
  [EXTRA_HOURS_DECISION.WITHDRAWN]: 'Withdrawn',
})

export const SETTLEMENT_STATUS_LABELS = Object.freeze({
  [SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE]: 'Awaiting payment choice',
  [SETTLEMENT_STATUS.PAID]: 'Paid',
  [SETTLEMENT_STATUS.DEFERRED_TO_NEXT_INSTALLMENT]: 'Deferred to next installment',
  [SETTLEMENT_STATUS.FAILED]: 'Failed',
  [SETTLEMENT_STATUS.CANCELLED]: 'Cancelled',
  [SETTLEMENT_STATUS.REFUNDED]: 'Refunded',
})

export const SETTLEMENT_OPTION_LABELS = Object.freeze({
  [SETTLEMENT_OPTIONS.PAY_NOW]: 'Pay now',
  [SETTLEMENT_OPTIONS.NEXT_INSTALLMENT]: 'Next installment',
})

export const PAYMENT_METHOD_LABELS = Object.freeze({
  [PAYMENT_METHODS.WALLET]: 'Wallet',
  [PAYMENT_METHODS.GATEWAY]: 'Payment gateway',
})

export const PAYMENT_STATUS_LABELS = Object.freeze({
  [PAYMENT_STATUS.PENDING]: 'Pending',
  [PAYMENT_STATUS.PAID]: 'Paid',
  [PAYMENT_STATUS.FAILED]: 'Failed',
  [PAYMENT_STATUS.CANCELLED]: 'Cancelled',
  [PAYMENT_STATUS.REFUNDED]: 'Refunded',
  [PAYMENT_STATUS.OUTSTANDING]: 'Outstanding',
})

export const GRADUATION_PLAN_STATUS_LABELS = Object.freeze({
  [GRADUATION_PLAN_STATUS.DRAFT]: 'Draft',
  [GRADUATION_PLAN_STATUS.SUBMITTED]: 'Submitted',
  [GRADUATION_PLAN_STATUS.ACCEPTED]: 'Accepted',
})

export const SCHEDULE_ACTIVITY_ACTION_LABELS = Object.freeze({
  [SCHEDULE_ACTIVITY_ACTIONS.PROCESSED]: 'Processed',
  [SCHEDULE_ACTIVITY_ACTIONS.REOPENED]: 'Reopened',
})

export const MAKE_UP_SESSION_STATUS_LABELS = Object.freeze({
  [MAKE_UP_SESSION_STATUS.SCHEDULED]: 'Scheduled',
  [MAKE_UP_SESSION_STATUS.CANCELLED]: 'Cancelled',
})

export const APPOINTMENT_STATUS_LABELS = Object.freeze({
  [APPOINTMENT_STATUS.BOOKED]: 'Booked',
  [APPOINTMENT_STATUS.CANCELLED]: 'Cancelled',
  [APPOINTMENT_STATUS.COMPLETED]: 'Completed',
})

export const APPOINTMENT_TOPIC_LABELS = Object.freeze({
  [APPOINTMENT_TOPICS.SCHEDULE]: 'Schedule and courses',
  [APPOINTMENT_TOPICS.PROBATION]: 'Probation',
  [APPOINTMENT_TOPICS.GRADUATION]: 'Graduation plan',
  [APPOINTMENT_TOPICS.EXTRA_HOURS]: 'Extra hours',
  [APPOINTMENT_TOPICS.OTHER]: 'Other',
})

export const RECOVERY_PLAN_STATUS_LABELS = Object.freeze({
  [RECOVERY_PLAN_STATUS.DRAFT]: 'Draft',
  [RECOVERY_PLAN_STATUS.ACTIVE]: 'Active',
  [RECOVERY_PLAN_STATUS.COMPLETED]: 'Completed',
  [RECOVERY_PLAN_STATUS.CANCELLED]: 'Cancelled',
})

export const RECOVERY_PLAN_PROGRESS_LABELS = Object.freeze({
  [RECOVERY_PLAN_PROGRESS.NOT_STARTED]: 'Not started',
  [RECOVERY_PLAN_PROGRESS.ON_TRACK]: 'On track',
  [RECOVERY_PLAN_PROGRESS.OFF_TRACK]: 'Off track',
})
