import mongoose from 'mongoose'
import { COURSE_RECORD_STATUS, GPA_SCALE, RECORD_SEASONS } from '../constants/index.js'
import { schemaOptions } from './schemas/schema-options.js'

const { ObjectId } = mongoose.Schema.Types

const GRADED_STATUSES = [COURSE_RECORD_STATUS.PASSED, COURSE_RECORD_STATUS.FAILED]
const LOWEST_PASSING_GRADE = 4.0

// One attempt at one course (reqs 54-56, 61). Retakes are separate records.
const academicRecordSchema = new mongoose.Schema(
  {
    student: { type: ObjectId, ref: 'User', required: true },
    course: { type: ObjectId, ref: 'Course', required: true },
    // e.g. "2025/2026"
    academicYear: { type: String, required: true, trim: true, match: /^\d{4}\/\d{4}$/ },
    season: { type: String, enum: Object.values(RECORD_SEASONS), required: true },
    // GUC numeric grade (0.7 best, 5.0 fail). GRADE_SCALE maps it to a letter.
    grade: { type: Number, min: GPA_SCALE.BEST, max: GPA_SCALE.WORST, default: null },
    status: { type: String, enum: Object.values(COURSE_RECORD_STATUS), required: true },
  },
  schemaOptions(),
)

academicRecordSchema.pre('validate', function () {
  const graded = GRADED_STATUSES.includes(this.status)
  if (graded && this.grade == null) {
    this.invalidate('grade', 'Passed and failed courses need a grade')
  }
  if (!graded && this.grade != null) {
    this.invalidate('grade', 'Current and unattended courses have no grade')
  }
  if (this.grade != null) {
    if (this.status === COURSE_RECORD_STATUS.PASSED && this.grade > LOWEST_PASSING_GRADE) {
      this.invalidate('grade', 'A passed course has a grade of 4.0 or better')
    }
    if (this.status === COURSE_RECORD_STATUS.FAILED && this.grade <= LOWEST_PASSING_GRADE) {
      this.invalidate('grade', 'A failed course has a grade worse than 4.0')
    }
  }
})

// Transcript by year (req 55)
academicRecordSchema.index({ student: 1, academicYear: 1, season: 1 })
academicRecordSchema.index({ student: 1, course: 1 })
// Failed and unattended courses as mandatory candidates (req 61)
academicRecordSchema.index({ student: 1, status: 1 })

export default mongoose.model('AcademicRecord', academicRecordSchema)
