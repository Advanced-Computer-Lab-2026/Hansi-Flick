import mongoose from 'mongoose'
import { REQUEST_DECISION } from '../constants/index.js'
import requestPlugin from './schemas/request.plugin.js'
import { schemaOptions } from './schemas/schema-options.js'

const { ObjectId } = mongoose.Schema.Types

// An Advisor's exit-exam request for a student's single remaining failed course
// that cannot be placed before graduation (reqs 108, 109, 115). Owner: 7amo; how
// it is stored beyond the shared fields is 7amo's call.
const exitExamRequestSchema = new mongoose.Schema(
  {
    student: { type: ObjectId, ref: 'User', required: true },
    course: { type: ObjectId, ref: 'Course', required: true },
    requestedBy: { type: ObjectId, ref: 'User', required: true },
    terms: [{ type: ObjectId, ref: 'Term' }],
    placementEvidence: {
      type: [{ course: { type: ObjectId, ref: 'Course' }, term: { type: ObjectId, ref: 'Term' } }],
      select: false,
      default: [],
    },
    // Why the course can't go in the next Winter, Spring or Summer term (req 108).
    reason: { type: String, required: true, trim: true, maxlength: 1000 },
    status: {
      type: String,
      enum: Object.values(REQUEST_DECISION),
      default: REQUEST_DECISION.PENDING,
    },
  },
  { ...schemaOptions(), optimisticConcurrency: true },
)
exitExamRequestSchema.plugin(requestPlugin)

exitExamRequestSchema.index({ student: 1, status: 1 })
exitExamRequestSchema.index({ status: 1, createdAt: -1 })

exitExamRequestSchema.index(
  { student: 1, course: 1, status: 1 },
  {
    unique: true,
    partialFilterExpression: {
      status: { $in: [REQUEST_DECISION.PENDING, REQUEST_DECISION.APPROVED] },
    },
  },
)

export default mongoose.model('ExitExamRequest', exitExamRequestSchema)
