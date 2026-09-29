import mongoose from 'mongoose'

const { ObjectId } = mongoose.Schema.Types

// One course in a schedule, with its assigned lecture, tutorial and lab slots.
// Shared by ScheduleTemplate and StudentSchedule (reqs 28-33).
const courseEntrySchema = new mongoose.Schema(
  {
    course: { type: ObjectId, ref: 'Course', required: true },
    offering: { type: ObjectId, ref: 'CourseOffering', required: true },
    slots: [{ type: ObjectId, ref: 'Slot' }],
    // Failed or unattended course that must be taken (reqs 61, 63).
    isMandatory: { type: Boolean, default: false },
    // Set when the course was added through extra hours (Sprint 2, reqs 83-102).
    extraHoursRequest: { type: ObjectId, ref: 'ExtraHoursRequest' },
  },
  { _id: false },
)

export default courseEntrySchema
