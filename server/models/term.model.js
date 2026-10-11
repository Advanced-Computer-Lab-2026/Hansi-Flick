import mongoose from 'mongoose'
import { SEASONS } from '../constants/index.js'
import { schemaOptions } from './schemas/schema-options.js'

const ACADEMIC_YEAR_PATTERN = /^\d{4}\/\d{4}$/

// Academic term and its deadlines (reqs 16, 17). Actions check the relevant deadline.
const termSchema = new mongoose.Schema(
  {
    // e.g. "2026/2027"
    academicYear: { type: String, required: true, trim: true, match: ACADEMIC_YEAR_PATTERN },
    season: { type: String, enum: Object.values(SEASONS), required: true },
    termStart: { type: Date, required: true },
    termEnd: { type: Date, required: true },
    teachingStart: { type: Date, required: true },
    teachingEnd: { type: Date, required: true },
    advisingDeadline: { type: Date, required: true },
    // Normal-student whole-schedule swap deadline.
    swapDeadline: { type: Date, required: true },
  },
  schemaOptions(),
)

termSchema.pre('validate', function () {
  if (ACADEMIC_YEAR_PATTERN.test(this.academicYear ?? '')) {
    const [first, second] = this.academicYear.split('/').map(Number)
    if (second !== first + 1) {
      this.invalidate('academicYear', 'Academic year must be two consecutive years, like 2026/2027')
    }
  }
  if (this.termStart && this.termEnd && this.termStart >= this.termEnd) {
    this.invalidate('termEnd', 'Term end must be after term start')
  }
  if (this.teachingStart && this.teachingEnd && this.teachingStart >= this.teachingEnd) {
    this.invalidate('teachingEnd', 'Teaching end must be after teaching start')
  }
  if (this.termStart && this.teachingStart && this.teachingStart < this.termStart) {
    this.invalidate('teachingStart', 'Teaching must start within the term')
  }
  if (this.termEnd && this.teachingEnd && this.teachingEnd > this.termEnd) {
    this.invalidate('teachingEnd', 'Teaching must end within the term')
  }
})

// The term that contains the given date, otherwise the most recent one.
// Every module uses this so they all agree on the "current term".
termSchema.statics.findCurrent = async function (date = new Date()) {
  const current = await this.findOne({ termStart: { $lte: date }, termEnd: { $gte: date } })
  return current ?? this.findOne().sort({ termStart: -1 })
}

termSchema.index({ academicYear: 1, season: 1 }, { unique: true })

export default mongoose.model('Term', termSchema)
