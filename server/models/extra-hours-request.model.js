import mongoose from 'mongoose'
import {
  EXTRA_HOURS_DECISION,
  EXTRA_HOUR_PRICES,
  SETTLEMENT_OPTIONS,
  SETTLEMENT_STATUS,
} from '../constants/index.js'
import requestPlugin from './schemas/request.plugin.js'
import { schemaOptions } from './schemas/schema-options.js'

const { ObjectId } = mongoose.Schema.Types

// One requested course. The price is saved when the request is submitted (agreed
// decision 2), so receipts never change if prices do.
const itemSchema = new mongoose.Schema(
  {
    course: { type: ObjectId, ref: 'Course', required: true },
    creditHours: { type: Number, required: true, min: 1 },
    isRepeat: { type: Boolean, default: false },
    // EGP per hour; filled from EXTRA_HOUR_PRICES when left out.
    pricePerHour: { type: Number, min: 0 },
    subtotal: { type: Number, min: 0 },
  },
  { _id: false },
)

// The eligibility checks the Advisor's request passed, shown to the Coordinator
// (reqs 83, 84). Saved as they were at submission.
const eligibilitySchema = new mongoose.Schema(
  {
    standardAllowance: Number,
    hoursBefore: Number,
    hoursAfter: Number,
    graduatingWithinYear: Boolean,
    probation: Boolean,
  },
  { _id: false },
)

// An Advisor's extra credit hours request for an advising student (reqs 83-102).
// Owners: Galaby (submit, list, decide, withdraw: 83-87, 96), Adham (settle and
// pay: 88-95, 97), Arwa (financial records, refund, cancel: 98-102, 127).
//
// Two statuses (agreed decision 1): `decision` is the Coordinator's, and
// `settlementStatus` starts at awaitingPaymentChoice on approval and then follows
// the payment. Approval alone never activates the hours (req 87).
const extraHoursRequestSchema = new mongoose.Schema(
  {
    // e.g. "EH-0001", from nextReference(REFERENCE_PREFIXES.EXTRA_HOURS_REQUEST).
    reference: { type: String, required: true, unique: true, trim: true },
    student: { type: ObjectId, ref: 'User', required: true },
    term: { type: ObjectId, ref: 'Term', required: true },
    requestedBy: { type: ObjectId, ref: 'User', required: true },
    items: {
      type: [itemSchema],
      validate: { validator: (items) => items.length > 0, message: 'Add at least one course' },
    },
    // Courses taken with the bachelor project count as extra hours (req 60).
    withBachelorProject: { type: Boolean, default: false },
    eligibility: { type: eligibilitySchema, default: undefined },
    // Totals are worked out from the items on save.
    totalHours: { type: Number, min: 0 },
    totalAmount: { type: Number, min: 0 },
    decision: {
      type: String,
      enum: Object.values(EXTRA_HOURS_DECISION),
      default: EXTRA_HOURS_DECISION.PENDING,
    },
    settlementStatus: { type: String, enum: Object.values(SETTLEMENT_STATUS) },
    settlementOption: { type: String, enum: Object.values(SETTLEMENT_OPTIONS) },
  },
  schemaOptions(),
)
extraHoursRequestSchema.plugin(requestPlugin)

extraHoursRequestSchema.pre('validate', function () {
  for (const item of this.items ?? []) {
    item.pricePerHour ??= item.isRepeat
      ? EXTRA_HOUR_PRICES.REPEATED_COURSE
      : EXTRA_HOUR_PRICES.NEW_COURSE
    item.subtotal = item.creditHours * item.pricePerHour
  }
  this.totalHours = (this.items ?? []).reduce((sum, item) => sum + item.creditHours, 0)
  this.totalAmount = (this.items ?? []).reduce((sum, item) => sum + item.subtotal, 0)
  if (this.settlementStatus && this.decision !== EXTRA_HOURS_DECISION.APPROVED) {
    this.invalidate('settlementStatus', 'Only an approved request can be settled')
  }
})

extraHoursRequestSchema.index({ student: 1, createdAt: -1 })
extraHoursRequestSchema.index({ decision: 1, settlementStatus: 1, createdAt: -1 })
extraHoursRequestSchema.index({ requestedBy: 1, decision: 1 })

export default mongoose.model('ExtraHoursRequest', extraHoursRequestSchema)
