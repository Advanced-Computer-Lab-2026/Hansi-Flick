import mongoose from 'mongoose'
import { ELECTIVE_STATUS } from '../constants/index.js'
import { schemaOptions } from './schemas/schema-options.js'

const { ObjectId } = mongoose.Schema.Types

// A normal student's ranked elective choices for one term (semesters 9-10), and
// what the coordinator's assignment gave them. One document per student and term;
// the student can change the ranking until it is assigned.
const electivePreferenceSchema = new mongoose.Schema(
  {
    student: { type: ObjectId, ref: 'User', required: true },
    term: { type: ObjectId, ref: 'Term', required: true },
    // Elective offerings, first choice first.
    choices: {
      type: [{ type: ObjectId, ref: 'CourseOffering' }],
      validate: {
        validator: (list) => new Set(list.map(String)).size === list.length,
        message: 'Each elective can be ranked only once',
      },
    },
    status: {
      type: String,
      enum: Object.values(ELECTIVE_STATUS),
      default: ELECTIVE_STATUS.PENDING,
    },
    // Filled in by the assignment.
    assigned: [{ type: ObjectId, ref: 'CourseOffering' }],
    assignedAt: Date,
  },
  schemaOptions(),
)

electivePreferenceSchema.index({ student: 1, term: 1 }, { unique: true })
electivePreferenceSchema.index({ term: 1, status: 1 })

export default mongoose.model('ElectivePreference', electivePreferenceSchema)
