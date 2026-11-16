import {
  ACADEMIC_STANDING,
  DAYS,
  EXTRA_HOURS_DECISION,
  PREFERENCE_CATEGORIES,
  REFERENCE_PREFIXES,
  ROLES,
  SETTLEMENT_OPTIONS,
  SETTLEMENT_STATUS,
  getCreditAllowance,
} from '../../constants/index.js'
import { ExtraHoursRequest, Preference, StudentSchedule, Wallet } from '../../models/index.js'
import { nextReference } from '../../utils/next-reference.js'

// Owner: Galaby. Extra seed data for my advisor, preferences and wallet (reqs 15, 57, 89).
// Base seed already creates wallets and two preference examples. This module
// adds a first-use preference for the seeded login student without duplicating
// the unique student/term preference record.
export default async function seed(base) {
  const student = base.users.advisingStudents.find((user) => user.role === ROLES.ADVISING_STUDENT)
  if (!student) throw new Error('Student-self seed requires an advising student')

  const term = base.terms.current
  const existingPreference = await Preference.findOne({ student: student._id, term: term._id })
  if (!existingPreference) {
    await Preference.create({
      student: student._id,
      term: term._id,
      preferredDays: [DAYS.SUNDAY, DAYS.TUESDAY],
      desiredDaysOff: [DAYS.THURSDAY],
      preferredGroups: [1, 2],
      priorities: [
        PREFERENCE_CATEGORIES.DESIRED_DAYS_OFF,
        PREFERENCE_CATEGORIES.PREFERRED_DAYS,
        PREFERENCE_CATEGORIES.PREFERRED_GROUPS,
      ],
      note: 'Prefer an earlier schedule when possible.',
    })
  }

  // Keep this explicit in the module even though base currently creates a
  // wallet for every advising student, so the page remains usable if that
  // shared fixture changes later.
  const wallet = await Wallet.findOne({ student: student._id })
  if (!wallet) await Wallet.create({ student: student._id, balance: 0, currency: 'EGP' })

  await seedExtraHoursRequests(base)
}

async function seedExtraHoursRequests(base) {
  const students = base.users.advisingStudents.filter(
    (candidate) =>
      candidate.academicStanding !== ACADEMIC_STANDING.PROBATION && candidate.assignedAdvisor,
  )
  const courses = Object.values(base.courses).slice(0, 3)
  if (students.length < 3 || courses.length < 3)
    throw new Error('Extra-hours fixtures need three eligible students and courses')
  const [pendingStudent, approvedStudent, withdrawnStudent] = students
  const examples = [
    { student: pendingStudent, decision: EXTRA_HOURS_DECISION.PENDING },
    {
      student: approvedStudent,
      decision: EXTRA_HOURS_DECISION.APPROVED,
      settlementOption: SETTLEMENT_OPTIONS.PAY_NOW,
      settlementStatus: SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE,
    },
    { student: withdrawnStudent, decision: EXTRA_HOURS_DECISION.WITHDRAWN },
  ]
  const coordinator = base.users.coordinator
  for (const [index, example] of examples.entries()) {
    const allowance =
      getCreditAllowance(example.student.currentSemester, example.student.academicStanding) ?? 24
    const schedule = await StudentSchedule.findOne({
      student: example.student._id,
      term: base.terms.current._id,
    }).populate('entries.course', 'creditHours')
    const hoursBefore = (schedule?.entries ?? []).reduce(
      (total, entry) => total + (entry.course?.creditHours ?? 0),
      0,
    )
    const isRepeat = index === 1
    const request = await ExtraHoursRequest.create({
      reference: await nextReference(REFERENCE_PREFIXES.EXTRA_HOURS_REQUEST),
      student: example.student._id,
      term: base.terms.current._id,
      requestedBy: example.student.assignedAdvisor,
      items: [{ course: courses[index]._id, creditHours: 1, isRepeat }],
      eligibility: {
        standardAllowance: allowance,
        hoursBefore,
        hoursAfter: hoursBefore + 1,
        graduatingWithinYear: example.student.currentSemester >= 9,
        probation: false,
      },
      decision: example.decision,
      decidedBy: example.decision === EXTRA_HOURS_DECISION.APPROVED ? coordinator._id : undefined,
      decidedAt: example.decision === EXTRA_HOURS_DECISION.PENDING ? undefined : new Date(),
      responseNote:
        example.decision === EXTRA_HOURS_DECISION.APPROVED
          ? 'Eligible for additional hours.'
          : undefined,
      settlementOption: example.settlementOption,
      settlementStatus: example.settlementStatus,
      history: [
        { status: EXTRA_HOURS_DECISION.PENDING, by: example.student.assignedAdvisor },
        ...(example.decision === EXTRA_HOURS_DECISION.PENDING
          ? []
          : [
              {
                status: example.decision,
                by:
                  example.decision === EXTRA_HOURS_DECISION.APPROVED
                    ? coordinator._id
                    : example.student.assignedAdvisor,
              },
            ]),
        ...(example.settlementStatus
          ? [{ status: example.settlementStatus, by: coordinator._id }]
          : []),
      ],
    })
    if (!request) throw new Error('Could not create Galaby extra-hours seed request')
  }
}
