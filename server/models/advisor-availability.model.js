import mongoose from 'mongoose'
import { APPOINTMENT_LENGTHS } from '../constants/index.js'
import timeRangeSchema from './schemas/time-range.schema.js'
import { schemaOptions } from './schemas/schema-options.js'

const { ObjectId } = mongoose.Schema.Types

// An Advisor's weekly meeting times for advising appointments (Sprint 3, feature 3).
// Owner: Goda. Each window is split into appointments of `appointmentLength` minutes.
const advisorAvailabilitySchema = new mongoose.Schema(
  {
    advisor: { type: ObjectId, ref: 'User', required: true, unique: true },
    // Each window has a day (required here, optional in the shared time range).
    windows: {
      type: [timeRangeSchema],
      validate: {
        validator: (windows) => windows.every((window) => window.day),
        message: 'Choose a day for every meeting window',
      },
    },
    appointmentLength: {
      type: Number,
      enum: APPOINTMENT_LENGTHS,
      default: 20,
    },
    office: { type: String, required: true, trim: true },
  },
  schemaOptions(),
)

export default mongoose.model('AdvisorAvailability', advisorAvailabilitySchema)
