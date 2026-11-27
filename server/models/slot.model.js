import mongoose from 'mongoose'
import {
  DAY_LABELS,
  DAYS,
  MEETING_FREQUENCIES,
  MEETING_WEEKS,
  SLOT_TYPE_LABELS,
  SLOT_TYPES,
  TIME_SLOTS,
  meetingsClash,
  formatTime,
} from '../constants/index.js'
import { schemaOptions } from './schemas/schema-options.js'

const { ObjectId } = mongoose.Schema.Types

// One class meeting of a group: a day, one of the five 90-minute GUC slots, a room,
// and whether it happens every week or every other week (odd or even weeks, as on
// the GUC timetable; the instructor decides, not the course hours).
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
    // Every-other-week meetings only.
    weeks: { type: String, enum: Object.values(MEETING_WEEKS) },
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
  if (this.frequency === MEETING_FREQUENCIES.BIWEEKLY) {
    this.weeks ??= MEETING_WEEKS.ODD
  } else if (this.weeks) {
    this.invalidate('weeks', 'Only every-other-week meetings have odd or even weeks')
  }
})

// One lecture, tutorial or lab group of an offering (reqs 22-26). The group is what
// a student picks; it can meet more than once a week, and the student attends
// every meeting. Capacity and seats belong to the group, not to each meeting.
//
// As on the GUC timetable, each tutorial and lab group belongs to a lecture group:
// tutorial 24 and lab 24 are the same ~25 students, inside lecture group 2. The
// numbers run straight through a batch (lecture group 1 has tutorials 1-2, group 2
// has 3-4, ...) and are the same in every course the batch takes, including courses
// with no lectures (English, Advanced Computer Lab).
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
    // Tutorial and lab groups only: the lecture group's number they belong to.
    lectureGroup: { type: Number, min: 1 },
    // suggestedMeetingCount (constants) pre-fills forms from the course hours, but
    // any number of meetings is allowed.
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

const describe = (meeting) => `${DAY_LABELS[meeting.day]} ${formatTime(meeting.startTime)}`

slotSchema.pre('validate', async function () {
  const meetings = this.meetings ?? []
  for (let i = 0; i < meetings.length; i += 1) {
    for (let j = i + 1; j < meetings.length; j += 1) {
      if (meetingsClash(meetings[i], meetings[j])) {
        this.invalidate('meetings', "A group's meetings can't overlap each other")
      }
    }
  }
  if (this.assignedCount > this.maxCapacity) {
    this.invalidate('maxCapacity', 'Capacity cannot be below the assigned-student count')
  }

  if (this.slotType === SLOT_TYPES.LECTURE) {
    if (this.lectureGroup != null) {
      this.invalidate('lectureGroup', 'Only tutorial and lab groups belong to a lecture group')
    }
    return
  }
  if (this.lectureGroup == null) {
    this.invalidate('lectureGroup', 'Choose the lecture group this group belongs to')
    return
  }

  const Slot = this.constructor
  const others = await Slot.find({ offering: this.offering, _id: { $ne: this._id } })
    .select('slotType groupNumber lectureGroup meetings')
    .session(this.$session() ?? null)
    .lean()
  const label = `${SLOT_TYPE_LABELS[this.slotType]} ${this.groupNumber}`

  // Courses with lectures: the lecture group must exist, and every one of its
  // students attends both, so the two can't clash. Courses without lectures
  // (English, ACL) still record the batch's lecture group for the same students.
  const lectures = others.filter((slot) => slot.slotType === SLOT_TYPES.LECTURE)
  if (lectures.length > 0) {
    const lecture = lectures.find((slot) => slot.groupNumber === this.lectureGroup)
    if (!lecture) {
      this.invalidate('lectureGroup', `This course has no lecture group ${this.lectureGroup}`)
      return
    }
    for (const meeting of meetings) {
      const clash = lecture.meetings.find((other) => meetingsClash(meeting, other))
      if (clash) {
        this.invalidate(
          'meetings',
          `${label} overlaps lecture group ${this.lectureGroup}'s lecture on ${describe(clash)}`,
        )
        return
      }
    }
  }

  // Tutorial N and lab N are the same students, so they share a lecture group.
  const partner = others.find(
    (slot) =>
      slot.slotType !== SLOT_TYPES.LECTURE &&
      slot.slotType !== this.slotType &&
      slot.groupNumber === this.groupNumber,
  )
  if (partner && partner.lectureGroup !== this.lectureGroup) {
    this.invalidate(
      'lectureGroup',
      `${SLOT_TYPE_LABELS[partner.slotType]} ${partner.groupNumber} belongs to lecture group ${partner.lectureGroup}, so ${label.toLowerCase()} must too`,
    )
  }
})

slotSchema.index({ offering: 1, slotType: 1, groupNumber: 1 }, { unique: true })
// Room checks: which meetings use a room on a day in a term.
slotSchema.index({ term: 1, 'meetings.day': 1, 'meetings.room': 1 })

export default mongoose.model('Slot', slotSchema)
