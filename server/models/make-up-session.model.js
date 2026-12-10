import mongoose from 'mongoose'
import { DAYS, MAKE_UP_SESSION_STATUS, TIME_SLOTS } from '../constants/index.js'
import requestPlugin from './schemas/request.plugin.js'
import { schemaOptions } from './schemas/schema-options.js'

const { ObjectId } = mongoose.Schema.Types

// A one-off make-up or extra session the Coordinator books for one lecture,
// tutorial or lab group (Sprint 3, feature 2). Owner: Layal.
//
// Its own collection, so schedules and slots never change: the students are the
// ones whose schedule has `slot`, and the free-time service counts the session as
// busy for them on `date`. Like class meetings, it uses one of the five daily slots.
// Cancel with changeStatus(MAKE_UP_SESSION_STATUS.CANCELLED, user, reason) after
// setting cancelReason.
const makeUpSessionSchema = new mongoose.Schema(
  {
    // e.g. "MU-0001", from nextReference(REFERENCE_PREFIXES.MAKE_UP_SESSION).
    reference: { type: String, required: true, unique: true, trim: true },
    term: { type: ObjectId, ref: 'Term', required: true },
    offering: { type: ObjectId, ref: 'CourseOffering', required: true },
    slot: { type: ObjectId, ref: 'Slot', required: true },
    // The calendar day in Cairo, stored as midnight UTC (cairoDay in
    // services/calendar-events.js). `day` is that date's weekday.
    date: { type: Date, required: true },
    day: { type: String, enum: Object.values(DAYS), required: true },
    startTime: { type: String, required: true },
    endTime: { type: String, required: true },
    room: { type: String, required: true, trim: true, uppercase: true },
    reason: { type: String, required: true, trim: true, maxlength: 500 },
    status: {
      type: String,
      enum: Object.values(MAKE_UP_SESSION_STATUS),
      default: MAKE_UP_SESSION_STATUS.SCHEDULED,
    },
    cancelReason: { type: String, trim: true, maxlength: 500 },
    createdBy: { type: ObjectId, ref: 'User', required: true },
  },
  schemaOptions(),
)
makeUpSessionSchema.plugin(requestPlugin)

makeUpSessionSchema.pre('validate', function () {
  const isStandardSlot = TIME_SLOTS.some(
    (slot) => slot.startTime === this.startTime && slot.endTime === this.endTime,
  )
  if (!isStandardSlot) {
    this.invalidate('startTime', 'A make-up session must use one of the five daily time slots')
  }
  if (this.status === MAKE_UP_SESSION_STATUS.CANCELLED && !this.cancelReason) {
    this.invalidate('cancelReason', 'A reason is required to cancel a make-up session')
  }
})

// Free-time and room checks: sessions on a date in a term.
makeUpSessionSchema.index({ term: 1, date: 1, status: 1 })
makeUpSessionSchema.index({ slot: 1, status: 1 })
// The database itself refuses two scheduled sessions in one room at one time, or two
// for one group at one time, so two bookings sent together can't both get through.
// Cancelled sessions free the room and time again.
const scheduledOnly = { partialFilterExpression: { status: MAKE_UP_SESSION_STATUS.SCHEDULED } }
makeUpSessionSchema.index(
  { room: 1, date: 1, startTime: 1 },
  { ...scheduledOnly, unique: true, name: 'room_time_held' },
)
makeUpSessionSchema.index(
  { slot: 1, date: 1, startTime: 1 },
  { ...scheduledOnly, unique: true, name: 'group_time_held' },
)

export default mongoose.model('MakeUpSession', makeUpSessionSchema)
