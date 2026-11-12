import mongoose from 'mongoose'
import { SWAP_REQUEST_STATUS } from '../constants/index.js'
import requestPlugin from './schemas/request.plugin.js'
import { schemaOptions } from './schemas/schema-options.js'

const { ObjectId } = mongoose.Schema.Types

// A normal student's whole-schedule swap request (reqs 35-39). Owner: Goda.
// currentGroup comes from the student's processed schedule and cannot be edited
// (req 35). The requester's identity is never shown to other students (req 36).
// On completion (req 37), decidedBy is the student who completed it.
const swapRequestSchema = new mongoose.Schema(
  {
    student: { type: ObjectId, ref: 'User', required: true },
    term: { type: ObjectId, ref: 'Term', required: true },
    schedule: { type: ObjectId, ref: 'StudentSchedule', required: true },
    currentGroup: { type: Number, required: true, min: 1 },
    desiredGroups: {
      type: [{ type: Number, min: 1 }],
      validate: {
        validator: (groups) => groups.length > 0 && new Set(groups).size === groups.length,
        message: 'Choose at least one desired group, each once',
      },
    },
    status: {
      type: String,
      enum: Object.values(SWAP_REQUEST_STATUS),
      default: SWAP_REQUEST_STATUS.OPEN,
    },
    // On completion (req 37): the completer's group, which the requester moved into.
    swappedGroup: { type: Number, min: 1 },
  },
  schemaOptions(),
)
swapRequestSchema.plugin(requestPlugin)

swapRequestSchema.pre('validate', function () {
  if (this.desiredGroups?.includes(this.currentGroup)) {
    this.invalidate('desiredGroups', 'A desired group must differ from the current group')
  }
})

// Only one active (open) swap request per student and term (req 35).
swapRequestSchema.index(
  { student: 1, term: 1 },
  { unique: true, partialFilterExpression: { status: SWAP_REQUEST_STATUS.OPEN } },
)
// Open requests that want a given group (req 36).
swapRequestSchema.index({ term: 1, status: 1, desiredGroups: 1 })

export default mongoose.model('SwapRequest', swapRequestSchema)
