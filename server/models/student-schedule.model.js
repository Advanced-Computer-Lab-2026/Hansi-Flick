import mongoose from 'mongoose'
import { SCHEDULE_STATUS, SEASONS } from '../constants/index.js'
import courseEntrySchema from './schemas/course-entry.schema.js'
import { schemaOptions } from './schemas/schema-options.js'

const { ObjectId } = mongoose.Schema.Types

const bachelorProjectSchema = new mongoose.Schema(
  {
    season: { type: String, enum: [SEASONS.WINTER, SEASONS.SPRING], required: true },
  },
  { _id: false },
)

// A student's schedule for one term (reqs 30-34, 49; Sprint 2 reqs 60-82).
//
// Only the schedule's own lifecycle is stored here. The workflow status and blocking
// step shown in lists come from getWorkflowStatus() in services/workflow.service.js,
// which combines this with related requests (reqs 6, 59).
const studentScheduleSchema = new mongoose.Schema(
  {
    student: { type: ObjectId, ref: 'User', required: true },
    term: { type: ObjectId, ref: 'Term', required: true },
    // Normal students: the group template this schedule was copied from (req 30).
    template: { type: ObjectId, ref: 'ScheduleTemplate' },
    entries: [courseEntrySchema],
    status: {
      type: String,
      enum: Object.values(SCHEDULE_STATUS),
      default: SCHEDULE_STATUS.DRAFT,
    },
    // +1 on every process or reopen; shown in the activity history (req 123).
    version: { type: Number, default: 1, min: 1 },
    createdBy: { type: ObjectId, ref: 'User' },
    readyForReviewAt: Date,
    readyForReviewBy: { type: ObjectId, ref: 'User' },
    processedAt: Date,
    processedBy: { type: ObjectId, ref: 'User' },
    reopenedAt: Date,
    reopenedBy: { type: ObjectId, ref: 'User' },
    reopenReason: { type: String, trim: true },
    // Sprint 2, req 60.
    bachelorProject: { type: bachelorProjectSchema, default: undefined },
  },
  schemaOptions(),
)

// Only available when entries.course is populated; otherwise undefined.
studentScheduleSchema.virtual('totalCreditHours').get(function () {
  const courses = (this.entries ?? []).map((entry) => entry.course)
  if (!courses.every((course) => typeof course?.creditHours === 'number')) return undefined
  return courses.reduce((total, course) => total + course.creditHours, 0)
})

studentScheduleSchema.pre('validate', function () {
  if (this.reopenedAt && !this.reopenReason) {
    this.invalidate('reopenReason', 'A reason is required to reopen a schedule')
  }
})

studentScheduleSchema.index({ student: 1, term: 1 }, { unique: true })
studentScheduleSchema.index({ term: 1, status: 1 })
studentScheduleSchema.index({ template: 1 })
// Unpublish and delete checks: is this offering or slot used by any schedule? (reqs 26, 27)
studentScheduleSchema.index({ 'entries.offering': 1 })
studentScheduleSchema.index({ 'entries.slots': 1 })

export default mongoose.model('StudentSchedule', studentScheduleSchema)
