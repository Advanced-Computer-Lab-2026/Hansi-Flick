import mongoose from 'mongoose'
import { DAYS, MEETING_FREQUENCIES, SLOT_TYPES, TIME_SLOTS } from '../constants/index.js'
import { schemaOptions } from './schemas/schema-options.js'

const { ObjectId } = mongoose.Schema.Types

// One class meeting of a group: a day, one of the five 90-minute GUC slots, a room,
// and whether it happens every week or every other week.
const meetingSchema = new mongoose.Schema(
  {
    day: { type: String, enum: Object.values(DAYS), required: true },
    // "HH:mm", always one of TIME_SLOTS (checked below).
    startTime: { type: String, required: true },
    endTime: { type: String, required: true },
    room: { type: String, required: true, trim: true },
    frequency: {
      type: String,
      enum: Object.values(MEETING_FREQUENCIES),
      default: MEETING_FREQUENCIES.WEEKLY,
    },
  },
  { _id: false },
)

meetingSchema.pre('validate', function () {
  const isStandardSlot = TIME_SLOTS.some(
    (slot) => slot.startTime === this.startTime && slot.endTime === this.endTime,
  )
  if (!isStandardSlot) {
    this.invalidate('startTime', 'A meeting must use one of the five daily time slots')
  }
})

// Two meetings clash when they share a day and their times overlap.
const meetingsOverlap = (a, b) =>
  a.day === b.day && a.startTime < b.endTime && b.startTime < a.endTime

// One lecture, tutorial or lab group of an offering (reqs 22-26). The group is what
// a student picks; it can meet more than once a week, and the student attends
// every meeting. Capacity and seats belong to the group, not to each meeting.
//
// assignedCount is a counter kept in step with schedules. Change it only with a
// conditional $inc so two users can never take the same final seat (reqs 76-78):
//   Slot.updateOne({ _id, $expr: { $lt: ['$assignedCount', '$maxCapacity'] } },
//                  { $inc: { assignedCount: 1 } })
const slotSchema = new mongoose.Schema(
  {
    offering: { type: ObjectId, ref: 'CourseOffering', required: true },
    // Copied from the offering so clash and room checks can query one term directly.
    term: { type: ObjectId, ref: 'Term', required: true },
    slotType: { type: String, enum: Object.values(SLOT_TYPES), required: true },
    groupNumber: { type: Number, required: true, min: 1 },
    // How many meetings the course needs comes from its hours (expectedMeetings
    // in constants); offerings check that when a group is created or edited.
    meetings: {
      type: [meetingSchema],
      validate: {
        validator: (meetings) => meetings.length > 0,
        message: 'A group needs at least one meeting',
      },
    },
    maxCapacity: { type: Number, required: true, min: 1 },
    assignedCount: { type: Number, default: 0, min: 0 },
  },
  schemaOptions(),
)

// System-calculated, never stored (req 22).
slotSchema.virtual('remainingCapacity').get(function () {
  return this.maxCapacity - this.assignedCount
})

slotSchema.pre('validate', function () {
  const meetings = this.meetings ?? []
  for (let i = 0; i < meetings.length; i += 1) {
    for (let j = i + 1; j < meetings.length; j += 1) {
      if (meetingsOverlap(meetings[i], meetings[j])) {
        this.invalidate('meetings', "A group's meetings can't overlap each other")
      }
    }
  }
  if (this.assignedCount > this.maxCapacity) {
    this.invalidate('maxCapacity', 'Capacity cannot be below the assigned-student count')
  }
})

slotSchema.index({ offering: 1, slotType: 1, groupNumber: 1 }, { unique: true })
// Room checks: which meetings use a room on a day in a term.
slotSchema.index({ term: 1, 'meetings.day': 1, 'meetings.room': 1 })

export default mongoose.model('Slot', slotSchema)
