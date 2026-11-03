import mongoose from 'mongoose'
import { MANDATORY_REMOVAL_REASONS, REQUEST_DECISION } from '../constants/index.js'
import requestPlugin from './schemas/request.plugin.js'
import { schemaOptions } from './schemas/schema-options.js'

const { ObjectId } = mongoose.Schema.Types

// An Advisor's request to remove a course from an advising student's mandatory list
// (reqs 64-69). Owner: Mohy. An approved request removes the course from the
// mandatory candidates (req 61) and from any unprocessed draft (req 69).
const mandatoryRemovalRequestSchema = new mongoose.Schema(
  {
    student: { type: ObjectId, ref: 'User', required: true },
    course: { type: ObjectId, ref: 'Course', required: true },
    term: { type: ObjectId, ref: 'Term', required: true },
    requestedBy: { type: ObjectId, ref: 'User', required: true },
    reason: { type: String, enum: Object.values(MANDATORY_REMOVAL_REASONS), required: true },
    explanation: { type: String, required: true, trim: true, maxlength: 1000 },
    status: {
      type: String,
      enum: Object.values(REQUEST_DECISION),
      default: REQUEST_DECISION.PENDING,
    },
  },
  schemaOptions(),
)
mandatoryRemovalRequestSchema.plugin(requestPlugin)

mandatoryRemovalRequestSchema.index({ student: 1, course: 1, status: 1 })
mandatoryRemovalRequestSchema.index({ status: 1, createdAt: -1 })
mandatoryRemovalRequestSchema.index({ requestedBy: 1, status: 1 })

export default mongoose.model('MandatoryRemovalRequest', mandatoryRemovalRequestSchema)
