import mongoose from 'mongoose'
import { MAJORS, PUBLICATION_STATUS } from '../constants/index.js'
import courseEntrySchema from './schemas/course-entry.schema.js'
import { schemaOptions } from './schemas/schema-options.js'

const { ObjectId } = mongoose.Schema.Types

// Standard schedule for normal students of one major, semester and study group
// (reqs 28-30, 34). Processed schedules are copied from the published template.
const scheduleTemplateSchema = new mongoose.Schema(
  {
    term: { type: ObjectId, ref: 'Term', required: true },
    major: { type: String, enum: Object.values(MAJORS), required: true },
    semester: { type: Number, required: true, min: 1, max: 10 },
    studyGroup: { type: Number, required: true, min: 1 },
    entries: [courseEntrySchema],
    status: {
      type: String,
      enum: Object.values(PUBLICATION_STATUS),
      default: PUBLICATION_STATUS.DRAFT,
    },
  },
  schemaOptions(),
)

scheduleTemplateSchema.index({ term: 1, major: 1, semester: 1, studyGroup: 1 }, { unique: true })
scheduleTemplateSchema.index({ term: 1, status: 1 })

export default mongoose.model('ScheduleTemplate', scheduleTemplateSchema)
