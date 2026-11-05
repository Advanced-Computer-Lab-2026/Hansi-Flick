import mongoose from 'mongoose'
import { ROLES, SCHEDULE_ACTIVITY_ACTIONS } from '../constants/index.js'
import { schemaOptions } from './schemas/schema-options.js'

const { ObjectId } = mongoose.Schema.Types

// The staff member as they were when they acted, so the history remains true
// if their name or email is corrected later.
const staffSchema = new mongoose.Schema(
  {
    user: { type: ObjectId, ref: 'User', required: true },
    fullName: { type: String, required: true },
    email: { type: String, required: true },
    role: { type: String, enum: Object.values(ROLES), required: true },
  },
  { _id: false },
)

// One automatically recorded processing or reopening of an advising schedule.
const scheduleActivitySchema = new mongoose.Schema(
  {
    student: { type: ObjectId, ref: 'User', required: true },
    schedule: { type: ObjectId, ref: 'StudentSchedule', required: true },
    action: { type: String, enum: Object.values(SCHEDULE_ACTIVITY_ACTIONS), required: true },
    scheduleVersion: { type: Number, required: true, min: 1 },
    staff: { type: staffSchema, required: true },
    reason: { type: String, trim: true, maxlength: 1000 },
  },
  schemaOptions(),
)

scheduleActivitySchema.pre('validate', function () {
  if (this.action === SCHEDULE_ACTIVITY_ACTIONS.REOPENED && !this.reason) {
    this.invalidate('reason', 'Reopening needs a reason')
  }
})

scheduleActivitySchema.index({ student: 1, createdAt: -1 })
scheduleActivitySchema.index({ action: 1, createdAt: -1 })
scheduleActivitySchema.index({ 'staff.email': 1 })

export default mongoose.model('ScheduleActivity', scheduleActivitySchema)
