import mongoose from 'mongoose'
import { schemaOptions } from './schemas/schema-options.js'

const { ObjectId } = mongoose.Schema.Types

export const SCHEDULE_ACTIVITY_ACTIONS = Object.freeze({
  PROCESSED: 'processed',
  REOPENED: 'reopened',
})

const scheduleActivitySchema = new mongoose.Schema(
  {
    student: { type: ObjectId, ref: 'User', required: true },
    schedule: { type: ObjectId, ref: 'StudentSchedule', required: true },
    action: { type: String, enum: Object.values(SCHEDULE_ACTIVITY_ACTIONS), required: true },
    scheduleVersion: { type: Number, required: true, min: 1 },
    actor: { type: ObjectId, ref: 'User', required: true },
    reopeningReason: { type: String, trim: true, maxlength: 500 },
    occurredAt: { type: Date, required: true },
  },
  schemaOptions(),
)

scheduleActivitySchema.index({ occurredAt: -1 })
scheduleActivitySchema.index({ student: 1, occurredAt: -1 })
scheduleActivitySchema.index({ action: 1, occurredAt: -1 })

export default mongoose.model('ScheduleActivity', scheduleActivitySchema)
