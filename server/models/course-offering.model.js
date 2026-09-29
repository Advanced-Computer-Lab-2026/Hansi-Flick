import mongoose from 'mongoose'
import { MAJORS, PUBLICATION_STATUS } from '../constants/index.js'
import { schemaOptions } from './schemas/schema-options.js'

const { ObjectId } = mongoose.Schema.Types

const eligibleGroupSchema = new mongoose.Schema(
  {
    major: { type: String, enum: Object.values(MAJORS), required: true },
    semester: { type: Number, min: 1, max: 10, required: true },
  },
  { _id: false },
)

// A catalogue course delivered in one term (reqs 22-27). Its lecture, tutorial and
// lab groups are Slot documents. Only published offerings can be scheduled.
const courseOfferingSchema = new mongoose.Schema(
  {
    course: { type: ObjectId, ref: 'Course', required: true },
    term: { type: ObjectId, ref: 'Term', required: true },
    // Names only: instructors have no accounts in this system.
    instructors: [{ type: String, trim: true }],
    eligibleGroups: [eligibleGroupSchema],
    publicationStatus: {
      type: String,
      enum: Object.values(PUBLICATION_STATUS),
      default: PUBLICATION_STATUS.DRAFT,
    },
    publishedAt: Date,
    // Source offering when duplicated from a previous term (Sprint 2, req 24).
    copiedFrom: { type: ObjectId, ref: 'CourseOffering' },
  },
  schemaOptions(),
)

// One offering per course per term.
courseOfferingSchema.index({ course: 1, term: 1 }, { unique: true })
courseOfferingSchema.index({ term: 1, publicationStatus: 1 })

export default mongoose.model('CourseOffering', courseOfferingSchema)
