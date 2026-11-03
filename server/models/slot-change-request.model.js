import mongoose from 'mongoose'
import { SLOT_TYPES } from '../constants/index.js'
import { schemaOptions } from './schemas/schema-options.js'

const { ObjectId } = mongoose.Schema.Types

export const SLOT_CHANGE_STATUSES = Object.freeze({
  PENDING: 'pending',
  APPROVED: 'approved',
  REJECTED: 'rejected',
  WITHDRAWN: 'withdrawn',
})

const slotChangeRequestSchema = new mongoose.Schema(
  {
    student: { type: ObjectId, ref: 'User', required: true },
    advisor: { type: ObjectId, ref: 'User', required: true },
    schedule: { type: ObjectId, ref: 'StudentSchedule', required: true },
    term: { type: ObjectId, ref: 'Term', required: true },
    course: { type: ObjectId, ref: 'Course', required: true },
    offering: { type: ObjectId, ref: 'CourseOffering', required: true },
    slotType: { type: String, enum: Object.values(SLOT_TYPES), required: true },
    currentSlot: { type: ObjectId, ref: 'Slot', required: true },
    replacementSlot: { type: ObjectId, ref: 'Slot' },
    preferenceNote: { type: String, trim: true, maxlength: 500 },
    status: {
      type: String,
      enum: Object.values(SLOT_CHANGE_STATUSES),
      default: SLOT_CHANGE_STATUSES.PENDING,
    },
    submittedAt: { type: Date, default: Date.now },
    decidedAt: Date,
    decidedBy: { type: ObjectId, ref: 'User' },
    responseNote: { type: String, trim: true, maxlength: 500 },
  },
  schemaOptions(),
)

slotChangeRequestSchema.index({ status: 1, submittedAt: -1 })
slotChangeRequestSchema.index({ advisor: 1, status: 1 })
slotChangeRequestSchema.index({ student: 1, submittedAt: -1 })

export default mongoose.model('SlotChangeRequest', slotChangeRequestSchema)
