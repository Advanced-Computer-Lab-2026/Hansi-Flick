import mongoose from 'mongoose'
import { DAYS, TIME_PATTERN } from '../../constants/index.js'

// A time window, optionally on one day. Times are "HH:mm", so string comparison
// orders them correctly.
const timeRangeSchema = new mongoose.Schema(
  {
    day: { type: String, enum: Object.values(DAYS) },
    startTime: { type: String, required: true, match: TIME_PATTERN },
    endTime: {
      type: String,
      required: true,
      match: TIME_PATTERN,
      validate: {
        validator(endTime) {
          return !this.startTime || endTime > this.startTime
        },
        message: 'End time must be after start time',
      },
    },
  },
  { _id: false },
)

export default timeRangeSchema
