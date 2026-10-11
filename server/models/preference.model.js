import mongoose from 'mongoose'
import { DAYS, PREFERENCE_CATEGORIES } from '../constants/index.js'
import { schemaOptions } from './schemas/schema-options.js'
import timeRangeSchema from './schemas/time-range.schema.js'

const { ObjectId } = mongoose.Schema.Types

const dayList = () => [{ type: String, enum: Object.values(DAYS) }]

// An advising student's scheduling preferences for one term (reqs 57, 58).
// One document per student and term, updated in place; updatedAt is the
// "last update time" advisors see.
const preferenceSchema = new mongoose.Schema(
  {
    student: { type: ObjectId, ref: 'User', required: true },
    term: { type: ObjectId, ref: 'Term', required: true },
    preferredDays: dayList(),
    avoidedDays: dayList(),
    desiredDaysOff: dayList(),
    preferredTimeRanges: [timeRangeSchema],
    avoidedTimeRanges: [timeRangeSchema],
    preferredGroups: [{ type: Number, min: 1 }],
    note: { type: String, trim: true, maxlength: 500 },
    // Categories in priority order, most important first.
    priorities: {
      type: [{ type: String, enum: Object.values(PREFERENCE_CATEGORIES) }],
      validate: {
        validator: (list) => new Set(list).size === list.length,
        message: 'Each preference category can be ranked only once',
      },
    },
  },
  schemaOptions(),
)

preferenceSchema.index({ student: 1, term: 1 }, { unique: true })

export default mongoose.model('Preference', preferenceSchema)
