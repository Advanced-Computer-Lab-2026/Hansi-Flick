import {
  ACADEMIC_STANDING,
  DAYS,
  COURSE_RECORD_STATUS,
  EXTRA_HOURS_DECISION,
  PREFERENCE_CATEGORIES,
  REFERENCE_PREFIXES,
  ROLES,
  SETTLEMENT_STATUS,
  getCreditAllowance,
} from '../../constants/index.js'
import {
  AcademicRecord,
  ExtraHoursRequest,
  Preference,
  StudentSchedule,
  Wallet,
} from '../../models/index.js'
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
  const term = base.terms.current
  const examples = [
    { studentId: '58-13390', decision: EXTRA_HOURS_DECISION.PENDING },
    {
      studentId: '55-10492',
      decision: EXTRA_HOURS_DECISION.APPROVED,
      settlementStatus: SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE,
    },
    { studentId: '64-10318', decision: EXTRA_HOURS_DECISION.WITHDRAWN },
  ]
  const coordinator = base.users.coordinator
  const offeredCodes = new Set([
    ...Object.keys(base.offerings.winter),
    ...Object.keys(base.offerings.winterElectives),
  ])
  for (const example of examples) {
    const student = base.users.advisingStudents.find(
      (candidate) => candidate.studentId === example.studentId,
    )
    if (!student?.assignedAdvisor || student.academicStanding === ACADEMIC_STANDING.PROBATION) {
      throw new Error(`Extra-hours fixture requires an eligible student ${example.studentId}`)
    }
    const allowance = getCreditAllowance(student.currentSemester, student.academicStanding)
    if (allowance == null)
      throw new Error(`No credit allowance for extra-hours fixture ${student.studentId}`)
    const [schedule, records, requests] = await Promise.all([
      StudentSchedule.findOne({ student: student._id, term: term._id }).populate(
        'entries.course',
        'creditHours',
      ),
      AcademicRecord.find({ student: student._id }).select('course status').lean(),
      ExtraHoursRequest.find({ student: student._id, term: term._id })
        .select('items.course decision')
        .lean(),
    ])
    const hoursBefore = (schedule?.entries ?? []).reduce(
      (total, entry) => total + (entry.course?.creditHours ?? 0),
      0,
    )
    const passed = new Set(
      records
        .filter((record) => record.status === COURSE_RECORD_STATUS.PASSED)
        .map((record) => String(record.course)),
    )
    const attempted = new Set(records.map((record) => String(record.course)))
    const unavailable = new Set([
      ...(schedule?.entries ?? []).map((entry) => String(entry.course?._id)),
      ...requests.flatMap((request) => request.items.map((item) => String(item.course))),
    ])
    if (
      example.decision === EXTRA_HOURS_DECISION.PENDING &&
      requests.some((request) => request.decision === EXTRA_HOURS_DECISION.PENDING)
    ) {
      throw new Error(
        `Extra-hours fixture student ${student.studentId} already has a pending request`,
      )
    }
    const courses = Object.values(base.courses).filter(
      (course) =>
        offeredCodes.has(course.code) &&
        course.creditHours > 0 &&
        !passed.has(String(course._id)) &&
        !unavailable.has(String(course._id)),
    )
    const course =
      example.decision === EXTRA_HOURS_DECISION.APPROVED
        ? (courses.find((candidate) => attempted.has(String(candidate._id))) ?? courses[0])
        : (courses.find((candidate) => !attempted.has(String(candidate._id))) ?? courses[0])
    if (!course) throw new Error(`No eligible course for extra-hours fixture ${student.studentId}`)
    const isRepeat = attempted.has(String(course._id))
    const request = await ExtraHoursRequest.create({
      reference: await nextReference(REFERENCE_PREFIXES.EXTRA_HOURS_REQUEST),
      student: student._id,
      term: term._id,
      requestedBy: student.assignedAdvisor,
      items: [{ course: course._id, creditHours: 1, isRepeat }],
      eligibility: {
        standardAllowance: allowance,
        hoursBefore,
        hoursAfter: hoursBefore + 1,
        graduatingWithinYear: student.currentSemester >= 9,
        probation: false,
      },
      decision: example.decision,
      decidedBy: example.decision === EXTRA_HOURS_DECISION.APPROVED ? coordinator._id : undefined,
      decidedAt: example.decision === EXTRA_HOURS_DECISION.PENDING ? undefined : new Date(),
      responseNote:
        example.decision === EXTRA_HOURS_DECISION.APPROVED
          ? 'Eligible for additional hours.'
          : undefined,
      settlementStatus: example.settlementStatus,
      history: [
        { status: EXTRA_HOURS_DECISION.PENDING, by: student.assignedAdvisor },
        ...(example.decision === EXTRA_HOURS_DECISION.PENDING
          ? []
          : [
              {
                status: example.decision,
                // Only the Advisor withdraws a request (req 96).
                by:
                  example.decision === EXTRA_HOURS_DECISION.APPROVED
                    ? coordinator._id
                    : student.assignedAdvisor,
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
