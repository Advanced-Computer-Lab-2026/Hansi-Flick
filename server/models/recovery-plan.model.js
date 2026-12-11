import mongoose from 'mongoose'
import {
  GPA_SCALE,
  PROBATION_GPA_THRESHOLD,
  RECOVERY_PLAN_PROGRESS,
  RECOVERY_PLAN_STATUS,
} from '../constants/index.js'
import requestPlugin from './schemas/request.plugin.js'
import { schemaOptions } from './schemas/schema-options.js'

const { ObjectId } = mongoose.Schema.Types

const OPEN_STATUSES = [RECOVERY_PLAN_STATUS.DRAFT, RECOVERY_PLAN_STATUS.ACTIVE]

const gradeField = { type: Number, min: GPA_SCALE.BEST, max: GPA_SCALE.WORST }

// One course in the plan. Mid-term grades live here, not in AcademicRecord: current
// courses can't hold a grade there.
const planCourseSchema = new mongoose.Schema(
  {
    course: { type: ObjectId, ref: 'Course', required: true },
    isRetake: { type: Boolean, default: false },
    targetGrade: { ...gradeField, required: true },
    // Entered by the Advisor during the term; null until then.
    midtermGrade: { ...gradeField, default: null },
    // The mid-term mark as entered by the Advisor (0–100); midtermGrade is its GUC grade.
    midtermPercentage: { type: Number, min: 0, max: 100, default: null },
  },
  { _id: false },
)

// An Advisor's recovery plan for an advising student on probation (Sprint 3,
// feature 5). Owner: Mohy, who sets the rules (target reachable, hours within the
// probation allowance, who may create and accept) in his service.
//
// status:   draft -> active (the student accepts) -> completed | cancelled
// progress: notStarted until the first mid-term grade, then onTrack or offTrack,
//           recalculated from the grades. Kept separate from status.
// Status changes go through changeStatus() so the history is complete.
const recoveryPlanSchema = new mongoose.Schema(
  {
    // e.g. "RP-0001", from nextReference(REFERENCE_PREFIXES.RECOVERY_PLAN).
    reference: { type: String, required: true, unique: true, trim: true },
    student: { type: ObjectId, ref: 'User', required: true },
    advisor: { type: ObjectId, ref: 'User', required: true },
    term: { type: ObjectId, ref: 'Term', required: true },
    targetGpa: { ...gradeField, required: true },
    maxCreditHours: { type: Number, required: true, min: 1 },
    // Optional name the Advisor gives the plan, e.g. "Spring retakes"; shown with the reference.
    name: { type: String, trim: true, maxlength: 80, default: '' },
    note: { type: String, trim: true, maxlength: 2000, default: '' },
    courses: { type: [planCourseSchema], default: [] },
    status: {
      type: String,
      enum: Object.values(RECOVERY_PLAN_STATUS),
      default: RECOVERY_PLAN_STATUS.DRAFT,
    },
    progress: {
      type: String,
      enum: Object.values(RECOVERY_PLAN_PROGRESS),
      default: RECOVERY_PLAN_PROGRESS.NOT_STARTED,
    },
    projectedGpa: { ...gradeField, default: null },
    acceptedAt: Date,
    completedAt: Date,
    lastCheckedAt: Date,
    cancelReason: { type: String, trim: true, maxlength: 500 },
  },
  schemaOptions(),
)
recoveryPlanSchema.plugin(requestPlugin)

recoveryPlanSchema.pre('validate', function () {
  if (this.targetGpa != null && this.targetGpa >= PROBATION_GPA_THRESHOLD) {
    this.invalidate('targetGpa', 'The target GPA must be better than 3.70 to leave probation')
  }
  if (this.status === RECOVERY_PLAN_STATUS.CANCELLED && !this.cancelReason) {
    this.invalidate('cancelReason', 'A reason is required to cancel a recovery plan')
  }
  if (this.status === RECOVERY_PLAN_STATUS.ACTIVE) this.acceptedAt ??= new Date()
  if (this.status === RECOVERY_PLAN_STATUS.COMPLETED) this.completedAt ??= new Date()
})

// One open (draft or active) plan per student per term.
recoveryPlanSchema.index(
  { student: 1, term: 1 },
  { unique: true, partialFilterExpression: { status: { $in: OPEN_STATUSES } } },
)
// Coordinator overview: plans by status and progress.
recoveryPlanSchema.index({ term: 1, status: 1, progress: 1 })
recoveryPlanSchema.index({ advisor: 1, status: 1 })

export default mongoose.model('RecoveryPlan', recoveryPlanSchema)
