import mongoose from 'mongoose'
import { GRADUATION_PLAN_STATUS, SEASONS } from '../constants/index.js'
import requestPlugin from './schemas/request.plugin.js'
import { schemaOptions } from './schemas/schema-options.js'

const { ObjectId } = mongoose.Schema.Types

// One remaining course placed in one of the next Winter, Spring or Summer terms.
const placementSchema = new mongoose.Schema(
  {
    course: { type: ObjectId, ref: 'Course', required: true },
    academicYear: { type: String, required: true, match: /^\d{4}\/\d{4}$/ },
    season: { type: String, enum: Object.values(SEASONS), required: true },
  },
  { _id: false },
)

// An Advisor's graduation plan for an advising student (reqs 103-114). Owner: 7amo,
// who may reshape the placements as he builds it. Drafts are private to their
// creator (req 106); rejection returns the plan to a draft (req 113) and is kept
// in history; the student sees it only once accepted (req 114).
const graduationPlanSchema = new mongoose.Schema(
  {
    student: { type: ObjectId, ref: 'User', required: true },
    createdBy: { type: ObjectId, ref: 'User', required: true },
    status: {
      type: String,
      enum: Object.values(GRADUATION_PLAN_STATUS),
      default: GRADUATION_PLAN_STATUS.DRAFT,
    },
    placements: { type: [placementSchema], default: [] },
    // The approved exit exam that replaces the single failed course (reqs 103, 107).
    exitExamRequest: { type: ObjectId, ref: 'ExitExamRequest' },
    title: { type: String, trim: true, maxlength: 160, default: 'Graduation plan' },
    notes: { type: String, trim: true, maxlength: 4000, default: '' },
    terms: [{ type: ObjectId, ref: 'Term' }],
    acceptedAt: Date,
    submittedAt: Date,
  },
  { ...schemaOptions(), optimisticConcurrency: true },
)
graduationPlanSchema.plugin(requestPlugin)

graduationPlanSchema.index({ createdBy: 1, status: 1 })
graduationPlanSchema.index({ student: 1, status: 1 })
graduationPlanSchema.index({ status: 1, submittedAt: -1 })

export default mongoose.model('GraduationPlan', graduationPlanSchema)
