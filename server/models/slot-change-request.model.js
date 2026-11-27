import mongoose from 'mongoose'
import { SLOT_CHANGE_STATUS, SLOT_TYPES } from '../constants/index.js'
import requestPlugin from './schemas/request.plugin.js'
import { schemaOptions } from './schemas/schema-options.js'

const { ObjectId } = mongoose.Schema.Types

// An advising student's request to change one assigned slot before processing
// (reqs 40-48). Owners: Nour (submit, view, withdraw: 40-42), Abdelrahman (staff
// list: 43-46), Goda (compare and decide: 47-48).
const slotChangeRequestSchema = new mongoose.Schema(
  {
    student: { type: ObjectId, ref: 'User', required: true },
    term: { type: ObjectId, ref: 'Term', required: true },
    schedule: { type: ObjectId, ref: 'StudentSchedule', required: true },
    course: { type: ObjectId, ref: 'Course', required: true },
    offering: { type: ObjectId, ref: 'CourseOffering', required: true },
    slotType: { type: String, enum: Object.values(SLOT_TYPES), required: true },
    currentSlot: { type: ObjectId, ref: 'Slot', required: true },
    pairedCurrentSlot: { type: ObjectId, ref: 'Slot' },
    // Optional, e.g. a preferred group or day (req 40).
    preferenceNote: { type: String, trim: true, maxlength: 500 },
    // The student's assigned advisor when the request was submitted, for the
    // Advisor's list and the "Advisor" filter (reqs 43, 45).
    advisor: { type: ObjectId, ref: 'User' },
    status: {
      type: String,
      enum: Object.values(SLOT_CHANGE_STATUS),
      default: SLOT_CHANGE_STATUS.PENDING,
    },
    // The exact replacement slot chosen on approval (reqs 41, 48).
    replacementSlot: { type: ObjectId, ref: 'Slot' },
    pairedReplacementSlot: { type: ObjectId, ref: 'Slot' },
  },
  schemaOptions(),
)
slotChangeRequestSchema.plugin(requestPlugin)

slotChangeRequestSchema.pre('validate', function () {
  if (this.status === SLOT_CHANGE_STATUS.APPROVED && !this.replacementSlot) {
    this.invalidate('replacementSlot', 'Approval needs the replacement slot')
  }
  if (
    this.status === SLOT_CHANGE_STATUS.APPROVED &&
    this.pairedCurrentSlot &&
    !this.pairedReplacementSlot
  ) {
    this.invalidate('pairedReplacementSlot', 'Approval needs the paired replacement slot')
  }
})

slotChangeRequestSchema.index({ student: 1, status: 1 })
slotChangeRequestSchema.index({ advisor: 1, status: 1, createdAt: -1 })
slotChangeRequestSchema.index({ schedule: 1, status: 1 })

export default mongoose.model('SlotChangeRequest', slotChangeRequestSchema)
