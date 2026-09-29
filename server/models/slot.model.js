import mongoose from 'mongoose'
import { DAYS, SLOT_TYPES, TIME_PATTERN } from '../constants/index.js'
import { schemaOptions } from './schemas/schema-options.js'

const { ObjectId } = mongoose.Schema.Types

// One lecture, tutorial or lab group of an offering (reqs 22-26).
//
// assignedCount is a counter kept in step with schedules. Change it only with a
// conditional $inc so two users can never take the same final seat (reqs 76-78):
//   Slot.updateOne({ _id, $expr: { $lt: ['$assignedCount', '$maxCapacity'] } },
//                  { $inc: { assignedCount: 1 } })
const slotSchema = new mongoose.Schema(
  {
    offering: { type: ObjectId, ref: 'CourseOffering', required: true },
    // Copied from the offering so clash and room checks can query one term directly.
    term: { type: ObjectId, ref: 'Term', required: true },
    slotType: { type: String, enum: Object.values(SLOT_TYPES), required: true },
    groupNumber: { type: Number, required: true, min: 1 },
    day: { type: String, enum: Object.values(DAYS), required: true },
    // "HH:mm"; string comparison orders these correctly.
    startTime: { type: String, required: true, match: TIME_PATTERN },
    endTime: { type: String, required: true, match: TIME_PATTERN },
    room: { type: String, required: true, trim: true },
    maxCapacity: { type: Number, required: true, min: 1 },
    assignedCount: { type: Number, default: 0, min: 0 },
  },
  schemaOptions(),
)

// System-calculated, never stored (req 22).
slotSchema.virtual('remainingCapacity').get(function () {
  return this.maxCapacity - this.assignedCount
})

slotSchema.pre('validate', function () {
  if (this.startTime && this.endTime && this.endTime <= this.startTime) {
    this.invalidate('endTime', 'End time must be after start time')
  }
  if (this.assignedCount > this.maxCapacity) {
    this.invalidate('maxCapacity', 'Capacity cannot be below the assigned-student count')
  }
})

slotSchema.index({ offering: 1, slotType: 1, groupNumber: 1 }, { unique: true })
slotSchema.index({ term: 1, day: 1, room: 1 })

export default mongoose.model('Slot', slotSchema)
