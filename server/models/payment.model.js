import mongoose from 'mongoose'
import { PAYMENT_METHODS, PAYMENT_STATUS, SETTLEMENT_OPTIONS } from '../constants/index.js'
import requestPlugin from './schemas/request.plugin.js'
import { schemaOptions } from './schemas/schema-options.js'

const { ObjectId } = mongoose.Schema.Types

const PAY_NOW_STATUSES = [
  PAYMENT_STATUS.PENDING,
  PAYMENT_STATUS.PAID,
  PAYMENT_STATUS.FAILED,
  PAYMENT_STATUS.CANCELLED,
  PAYMENT_STATUS.REFUNDED,
]
const DEFERRED_STATUSES = [PAYMENT_STATUS.OUTSTANDING, PAYMENT_STATUS.CANCELLED]

// One way an approved extra-hours request is settled (agreed decisions 3, 4, 6):
// a "pay now" attempt by wallet or test-mode gateway (reqs 91, 93; every retry is
// a new record), or a deferred charge on the next installment (req 92). These are
// also the financial records (reqs 97-102). Owners: Adham (create and pay),
// Arwa (list, refund, cancel).
//
// Never store card numbers, CVVs or gateway passwords (req 91): only the
// gateway's own transaction reference.
const paymentSchema = new mongoose.Schema(
  {
    extraHoursRequest: { type: ObjectId, ref: 'ExtraHoursRequest', required: true },
    student: { type: ObjectId, ref: 'User', required: true },
    amount: { type: Number, required: true, min: 0.01 },
    settlementOption: {
      type: String,
      enum: Object.values(SETTLEMENT_OPTIONS),
      required: true,
    },
    // Pay now only.
    method: { type: String, enum: Object.values(PAYMENT_METHODS) },
    status: { type: String, enum: Object.values(PAYMENT_STATUS), required: true },
    // Pay now: the gateway's transaction reference, or the wallet transaction's id.
    transactionReference: { type: String, trim: true },
    walletTransaction: { type: ObjectId, ref: 'WalletTransaction' },
    failureReason: { type: String, trim: true },
    // Deferred charge only: "DEF-0001" and the term of the next installment.
    deferredReference: { type: String, trim: true },
    installmentTerm: { type: ObjectId, ref: 'Term' },
    paidAt: Date,
    // Refund (paid) or cancellation (deferred charge), req 102.
    reversedAt: Date,
    reversedBy: { type: ObjectId, ref: 'User' },
    refundWalletTransaction: { type: ObjectId, ref: 'WalletTransaction' },
  },
  schemaOptions(),
)
paymentSchema.plugin(requestPlugin)

paymentSchema.pre('validate', function () {
  if (this.settlementOption === SETTLEMENT_OPTIONS.PAY_NOW) {
    if (!this.method) this.invalidate('method', 'Choose the wallet or the payment gateway')
    if (!PAY_NOW_STATUSES.includes(this.status)) {
      this.invalidate('status', 'Not a status of a pay-now payment')
    }
  }
  if (this.settlementOption === SETTLEMENT_OPTIONS.NEXT_INSTALLMENT) {
    if (this.method) this.invalidate('method', 'A deferred charge is not paid now')
    if (!this.deferredReference)
      this.invalidate('deferredReference', 'Deferred charges need a reference')
    if (!this.installmentTerm) this.invalidate('installmentTerm', 'Choose the installment term')
    if (!DEFERRED_STATUSES.includes(this.status)) {
      this.invalidate('status', 'Not a status of a deferred charge')
    }
  }
  if (this.status === PAYMENT_STATUS.PAID && !this.transactionReference) {
    this.invalidate('transactionReference', 'A paid payment needs its transaction reference')
  }
})

paymentSchema.index({ student: 1, createdAt: -1 })
paymentSchema.index({ extraHoursRequest: 1, createdAt: -1 })
paymentSchema.index({ status: 1, settlementOption: 1, createdAt: -1 })
paymentSchema.index({ transactionReference: 1 }, { sparse: true })
paymentSchema.index({ deferredReference: 1 }, { unique: true, sparse: true })

export default mongoose.model('Payment', paymentSchema)
