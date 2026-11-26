import {
  EXTRA_HOURS_DECISION,
  REFERENCE_PREFIXES,
  ACADEMIC_STANDING,
  SEASONS,
  SETTLEMENT_STATUS,
  getCreditAllowance,
} from '../../constants/index.js'
import { ExtraHoursRequest, StudentSchedule, Term } from '../../models/index.js'
import { nextReference } from '../../utils/next-reference.js'

// Owner: Adham. Extra seed data for advisor management and assignment (reqs 11–14)
// and for extra-hours payments (reqs 88, 90–95, 97).
// Runs after seed/base.js; `base` holds everything base created (see the end of
// base.js): users, terms, courses, offerings, templates, schedules and wallets.
export default async function seed(base) {
  // Keep one existing advisor out of the advising system so the coordinator can
  // demonstrate adding an advisor back by email without creating duplicate staff
  // accounts. Their account stays active: removed advisors can still log in (req 12).
  const advisor = base.users.advisors.at(-1)
  if (!advisor) throw new Error('Advisor management seed requires an existing advisor')
  advisor.inAdvisingSystem = false
  await advisor.save()

  await seedExtraHoursPayments(base)
}

// Req 92 adds an approved amount to the next term's installment, so a term after
// the current one must exist. The current term still contains today's date, so this
// does not change which term is "current".
async function seedNextTerm(current) {
  const existing = await Term.findOne({ termStart: { $gt: current.termEnd } })
  if (existing) return existing
  return Term.create({
    academicYear: '2026/2027',
    season: SEASONS.SPRING,
    termStart: new Date('2027-02-06'),
    termEnd: new Date('2027-06-26'),
    teachingStart: new Date('2027-02-13'),
    teachingEnd: new Date('2027-05-27'),
    advisingDeadline: new Date('2027-02-11'),
    swapDeadline: new Date('2027-02-25'),
  })
}

// Laila Magdy (semester 6, allowance 30, not on probation) gets one approved request
// that is waiting for her payment choice and costs exactly her wallet balance
// (800 EGP, 1 new-course hour, within the req 83 limits),
// so paying from the wallet can be shown. Yasmin's request from the base seed costs
// more than her wallet, which shows the "not enough balance" rule and the gateway.
async function seedExtraHoursPayments(base) {
  await seedNextTerm(base.terms.current)

  const coordinator = base.users.coordinator
  const student = base.users.advisingStudents.find(
    (candidate) => candidate.studentId === '61-12876',
  )
  if (!student?.assignedAdvisor || student.academicStanding === ACADEMIC_STANDING.PROBATION) {
    throw new Error('Extra-hours payments seed requires an eligible Laila Magdy fixture')
  }
  const course = Object.values(base.courses).find((candidate) => candidate.code === 'DMET 703')
  if (!course) throw new Error('Extra-hours payments seed requires course DMET 703')

  // The same eligibility summary a real request stores when it is submitted (req 84).
  const schedule = await StudentSchedule.findOne({
    student: student._id,
    term: base.terms.current._id,
  }).populate('entries.course', 'creditHours')
  const hoursBefore = (schedule?.entries ?? []).reduce(
    (total, entry) => total + (entry.course?.creditHours ?? 0),
    0,
  )

  const step = (status, by, minutesAfter, note) => ({
    status,
    by: by._id ?? by,
    at: new Date(Date.UTC(2026, 9, 12, 9, minutesAfter)),
    note,
  })
  await ExtraHoursRequest.create({
    reference: await nextReference(REFERENCE_PREFIXES.EXTRA_HOURS_REQUEST),
    student: student._id,
    term: base.terms.current._id,
    requestedBy: student.assignedAdvisor,
    items: [{ course: course._id, creditHours: 1, isRepeat: false }],
    eligibility: {
      standardAllowance: getCreditAllowance(student.currentSemester, student.academicStanding),
      hoursBefore,
      hoursAfter: hoursBefore + 1,
      graduatingWithinYear: student.currentSemester >= 9,
      probation: false,
    },
    decision: EXTRA_HOURS_DECISION.APPROVED,
    decidedBy: coordinator._id,
    decidedAt: new Date(Date.UTC(2026, 9, 12, 12, 0)),
    responseNote: 'Eligible and within the allowed hours.',
    settlementStatus: SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE,
    history: [
      step(EXTRA_HOURS_DECISION.PENDING, student.assignedAdvisor, 0),
      step(EXTRA_HOURS_DECISION.APPROVED, coordinator, 180),
      step(SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE, coordinator, 180),
    ],
  })
}
