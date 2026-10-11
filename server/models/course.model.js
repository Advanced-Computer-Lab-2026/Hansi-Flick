import mongoose from 'mongoose'
import { COURSE_TYPES, MAJORS, SEASONS } from '../constants/index.js'
import { schemaOptions } from './schemas/schema-options.js'

const { ObjectId } = mongoose.Schema.Types

// "DMET603" -> "DMET 603", "CSEN  703" -> "CSEN 703". Also use it for CSV import (req 128).
export function normalizeCourseCode(code) {
  if (typeof code !== 'string') return code
  return code
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/^([A-Za-z]+) ?(\d)/, '$1 $2')
}

// Where the course sits in one major's study plan. The same course can sit in
// different semesters per major (DMET 502: DMET semester 5, CSEN semester 7).
// Electives have no fixed semester.
const curriculumPlacementSchema = new mongoose.Schema(
  {
    major: { type: String, enum: Object.values(MAJORS), required: true },
    semester: { type: Number, min: 1, max: 10, default: null },
  },
  { _id: false },
)

// Catalogue course (reqs 18-21, 128).
const courseSchema = new mongoose.Schema(
  {
    code: { type: String, required: true, unique: true, set: normalizeCourseCode },
    name: { type: String, required: true, trim: true },
    creditHours: { type: Number, required: true, min: 0 },
    // 2 hours = 1 weekly lecture, tutorial or lab (curriculum sheet).
    lectureHours: { type: Number, default: 0, min: 0 },
    tutorialHours: { type: Number, default: 0, min: 0 },
    labHours: { type: Number, default: 0, min: 0 },
    courseType: { type: String, enum: Object.values(COURSE_TYPES), required: true },
    curriculum: {
      type: [curriculumPlacementSchema],
      validate: [
        {
          validator: (placements) => placements.length > 0,
          message: 'A course belongs to at least one major',
        },
        {
          validator: (placements) =>
            new Set(placements.map((p) => p.major)).size === placements.length,
          message: 'Each major can appear only once',
        },
      ],
    },
    offeringSeasons: [{ type: String, enum: Object.values(SEASONS) }],
    prerequisites: [{ type: ObjectId, ref: 'Course' }],
  },
  schemaOptions(),
)

courseSchema.pre('validate', function () {
  if (this.prerequisites?.some((id) => id.equals(this._id))) {
    this.invalidate('prerequisites', 'A course cannot be its own prerequisite')
  }
})

courseSchema.index({ courseType: 1 })
courseSchema.index({ 'curriculum.major': 1, 'curriculum.semester': 1 })

export default mongoose.model('Course', courseSchema)
