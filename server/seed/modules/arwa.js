import { createHash } from 'node:crypto'
import mongoose from 'mongoose'
import {
  ACADEMIC_STANDING,
  ACCOUNT_STATUS,
  EXTRA_HOURS_DECISION,
  PAYMENT_METHODS,
  PAYMENT_STATUS,
  REFERENCE_PREFIXES,
  ROLES,
  SEASONS,
  SETTLEMENT_OPTIONS,
  SETTLEMENT_STATUS,
} from '../../constants/index.js'
import { Course, ExtraHoursRequest, Payment, Term, User } from '../../models/index.js'
import { nextReference } from '../../utils/next-reference.js'

// Owner: Arwa. Extra financial records for reqs 98-102 and 127.
// Base seed already adds a failed, paid and deferred record. These two earlier
// pay-now attempts give the financial records page distinct dates and statuses
// for its search and filter demonstrations.
export default async function seed(base) {
  const student = base.users.advisingStudents.find((user) => user.fullName === 'Laila Magdy')
  const request = await ExtraHoursRequest.findOne({ reference: 'EH-0003' })
  if (!student || !request) throw new Error('Financial record seed requires Laila and EH-0003')

  const attempts = [
    {
      status: PAYMENT_STATUS.PENDING,
      at: new Date('2026-02-05T15:00:00'),
      note: 'Gateway payment started',
    },
    {
      status: PAYMENT_STATUS.CANCELLED,
      at: new Date('2026-02-05T15:05:00'),
      note: 'Student cancelled the gateway payment',
    },
  ]

  await Promise.all(
    attempts.map(({ status, at, note }) =>
      new Payment({
        extraHoursRequest: request._id,
        student: student._id,
        amount: request.totalAmount,
        settlementOption: SETTLEMENT_OPTIONS.PAY_NOW,
        method: PAYMENT_METHODS.GATEWAY,
        status,
        history: [{ status, by: student._id, at, note }],
        createdAt: at,
        updatedAt: at,
      }).save({ timestamps: false }),
    ),
  )
}

const SAMPLE_NOTE = 'Sample for financial-records testing (Req 102)'
const SAMPLE_REQUESTS = [
  {
    studentId: '58-10877', // Ali Samy
    courseCode: 'MNGT 601',
    isRepeat: true,
    term: 'previous',
    amount: 2000,
    attempts: [
      { status: PAYMENT_STATUS.FAILED, at: '2026-02-10T10:00:00+02:00', note: 'Sandbox decline' },
      { status: PAYMENT_STATUS.PAID, at: '2026-02-11T10:00:00+02:00' },
    ],
  },
  {
    studentId: '55-10492', // Hassan Ibrahim
    courseCode: 'CSEN 703',
    isRepeat: true,
    term: 'current',
    amount: 4000,
    attempts: [{ status: PAYMENT_STATUS.OUTSTANDING, at: '2026-11-03T10:00:00+02:00' }],
  },
  {
    studentId: '58-13390', // Karim Mostafa
    courseCode: 'CSEN 903',
    isRepeat: false,
    term: 'current',
    amount: 3200,
    attempts: [{ status: PAYMENT_STATUS.OUTSTANDING, at: '2026-11-06T10:00:00+02:00' }],
  },
  {
    studentId: '64-10318', // Omar Fekry
    courseCode: 'RPW 401',
    isRepeat: false,
    term: 'current',
    amount: 1600,
    attempts: [
      {
        status: PAYMENT_STATUS.CANCELLED,
        at: '2026-11-09T10:00:00+02:00',
        note: 'Sandbox checkout cancelled',
      },
    ],
  },
]

const SETTLEMENT_BY_SAMPLE_STATUS = {
  [PAYMENT_STATUS.PAID]: SETTLEMENT_STATUS.PAID,
  [PAYMENT_STATUS.FAILED]: SETTLEMENT_STATUS.FAILED,
  [PAYMENT_STATUS.CANCELLED]: SETTLEMENT_STATUS.CANCELLED,
  [PAYMENT_STATUS.OUTSTANDING]: SETTLEMENT_STATUS.DEFERRED_TO_NEXT_INSTALLMENT,
}

function historyStep(status, by, at, note) {
  return { status, by, at, note }
}

async function addSampleRequest({ spec, student, course, term, nextTerm, coordinator, session }) {
  // Stable IDs let this loader skip its own samples on later runs, even after a reversal.
  const sampleKey = `arwa:financial-records:v1:${spec.studentId}:${spec.courseCode}`
  const requestId = new mongoose.Types.ObjectId(
    createHash('sha256').update(sampleKey).digest('hex').slice(0, 24),
  )
  const existing = await ExtraHoursRequest.findById(requestId).session(session).lean()
  if (existing) {
    if (existing.responseNote !== SAMPLE_NOTE || String(existing.student) !== String(student._id)) {
      throw new Error('A financial-record sample ID is already in use')
    }
    return { reference: existing.reference, added: 0 }
  }

  const deferred = spec.attempts[0].status === PAYMENT_STATUS.OUTSTANDING
  const settlementOption = deferred
    ? SETTLEMENT_OPTIONS.NEXT_INSTALLMENT
    : SETTLEMENT_OPTIONS.PAY_NOW
  const createdAt = new Date(Date.parse(spec.attempts[0].at) - 86_400_000)
  const decidedAt = new Date(createdAt.getTime() + 3_600_000)
  const settledAt = new Date(spec.attempts.at(-1).at)
  const reference = await nextReference(REFERENCE_PREFIXES.EXTRA_HOURS_REQUEST)

  const request = new ExtraHoursRequest({
    _id: requestId,
    reference,
    student: student._id,
    term: term._id,
    requestedBy: student.assignedAdvisor,
    items: [{ course: course._id, creditHours: course.creditHours, isRepeat: spec.isRepeat }],
    decision: EXTRA_HOURS_DECISION.APPROVED,
    decidedBy: coordinator._id,
    decidedAt,
    responseNote: SAMPLE_NOTE,
    settlementOption,
    settlementStatus: SETTLEMENT_BY_SAMPLE_STATUS[spec.attempts.at(-1).status],
    history: [
      historyStep(EXTRA_HOURS_DECISION.PENDING, student.assignedAdvisor, createdAt),
      historyStep(EXTRA_HOURS_DECISION.APPROVED, coordinator._id, decidedAt, SAMPLE_NOTE),
      historyStep(SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE, coordinator._id, decidedAt),
      ...spec.attempts.map(({ status, at, note }) =>
        historyStep(SETTLEMENT_BY_SAMPLE_STATUS[status], student._id, new Date(at), note),
      ),
    ],
    createdAt,
    updatedAt: settledAt,
  })
  await request.validate()
  if (request.totalAmount !== spec.amount) {
    throw new Error(
      `Financial-record sample price differs from the catalogue for ${spec.courseCode}`,
    )
  }
  await request.save({ session, timestamps: false })

  for (const { status, at, note } of spec.attempts) {
    const date = new Date(at)
    const payment = new Payment({
      extraHoursRequest: request._id,
      student: student._id,
      amount: request.totalAmount,
      settlementOption,
      status,
      ...(deferred
        ? {
            deferredReference: await nextReference(REFERENCE_PREFIXES.DEFERRED_CHARGE),
            installmentTerm: nextTerm._id,
          }
        : {
            method: PAYMENT_METHODS.GATEWAY,
            ...(status === PAYMENT_STATUS.PAID
              ? { transactionReference: `sandbox_txn_req102_${reference}`, paidAt: date }
              : { failureReason: note }),
          }),
      history: [
        ...(!deferred
          ? [historyStep(PAYMENT_STATUS.PENDING, student._id, new Date(date.getTime() - 60_000))]
          : []),
        historyStep(status, student._id, date, note),
      ],
      createdAt: date,
      updatedAt: date,
    })
    await payment.save({ session, timestamps: false })
  }
  return { reference, added: spec.attempts.length }
}

// Opt-in fixtures for Arwa's existing development data. The standard seed never calls this.
export async function seedFinancialRecordSamples() {
  if (mongoose.connection.name !== 'acl_arwa') {
    throw new Error('Financial-record samples require the personal acl_arwa database')
  }
  const [previous, current, coordinator, students, courses] = await Promise.all([
    Term.findOne({ academicYear: '2025/2026', season: SEASONS.SPRING }).lean(),
    Term.findOne({ academicYear: '2026/2027', season: SEASONS.WINTER }).lean(),
    User.findOne({ role: ROLES.COORDINATOR, accountStatus: ACCOUNT_STATUS.ACTIVE }).lean(),
    User.find({
      studentId: { $in: SAMPLE_REQUESTS.map(({ studentId }) => studentId) },
      role: ROLES.ADVISING_STUDENT,
      accountStatus: ACCOUNT_STATUS.ACTIVE,
      academicStanding: ACADEMIC_STANDING.GOOD,
    })
      .select('studentId assignedAdvisor')
      .lean(),
    Course.find({ code: { $in: SAMPLE_REQUESTS.map(({ courseCode }) => courseCode) } })
      .select('code creditHours')
      .lean(),
  ])
  if (!previous || !current || !coordinator) {
    throw new Error(
      'Financial-record samples require the two seeded terms and an active coordinator',
    )
  }
  const nextTerm = await Term.findOne({ termStart: { $gt: current.termEnd } })
    .sort({ termStart: 1 })
    .lean()
  if (!nextTerm) throw new Error('Financial-record samples require the next installment term')

  const terms = { previous, current }
  const samples = SAMPLE_REQUESTS.map((spec) => {
    const student = students.find(({ studentId }) => studentId === spec.studentId)
    const course = courses.find(({ code }) => code === spec.courseCode)
    if (!student?.assignedAdvisor || !course) {
      throw new Error(`Missing advising student, advisor, or course for sample ${spec.courseCode}`)
    }
    return { spec, student, course, term: terms[spec.term] }
  })

  return mongoose.connection.transaction(async (session) => {
    const result = []
    for (const sample of samples) {
      result.push(await addSampleRequest({ ...sample, nextTerm, coordinator, session }))
    }
    return result
  })
}
