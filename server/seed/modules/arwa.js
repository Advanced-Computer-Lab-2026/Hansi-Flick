import { PAYMENT_METHODS, PAYMENT_STATUS, SETTLEMENT_OPTIONS } from '../../constants/index.js'
import { ExtraHoursRequest, Payment } from '../../models/index.js'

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
