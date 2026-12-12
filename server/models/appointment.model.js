import mongoose from 'mongoose'
import {
  APPOINTMENT_REMINDERS,
  APPOINTMENT_STATUS,
  APPOINTMENT_TOPICS,
  DAYS,
  TIME_PATTERN,
} from '../constants/index.js'
import requestPlugin from './schemas/request.plugin.js'
import { schemaOptions } from './schemas/schema-options.js'

const { ObjectId } = mongoose.Schema.Types

const actionItemSchema = new mongoose.Schema({
  text: { type: String, required: true, trim: true, maxlength: 300 },
  done: { type: Boolean, default: false },
  doneAt: Date,
})

// An advising student's meeting with their own Advisor (Sprint 3, feature 3).
// Owner: Goda. The free-time service counts booked appointments as busy, so classes,
// make-up sessions and appointments never overlap. Status changes go through
// changeStatus() so the history is complete.
const appointmentSchema = new mongoose.Schema(
  {
    // e.g. "AP-0001", from nextReference(REFERENCE_PREFIXES.APPOINTMENT).
    reference: { type: String, required: true, unique: true, trim: true },
    student: { type: ObjectId, ref: 'User', required: true },
    advisor: { type: ObjectId, ref: 'User', required: true },
    term: { type: ObjectId, ref: 'Term', required: true },
    // The calendar day in Cairo, stored as midnight UTC (cairoDay).
    date: { type: Date, required: true },
    day: { type: String, enum: Object.values(DAYS), required: true },
    startTime: { type: String, required: true, match: TIME_PATTERN },
    endTime: { type: String, required: true, match: TIME_PATTERN },
    office: { type: String, required: true, trim: true },
    topic: { type: String, enum: Object.values(APPOINTMENT_TOPICS), required: true },
    studentNote: { type: String, trim: true, maxlength: 1000 },
    status: {
      type: String,
      enum: Object.values(APPOINTMENT_STATUS),
      default: APPOINTMENT_STATUS.BOOKED,
    },
    cancelReason: { type: String, trim: true, maxlength: 500 },
    // The Advisor's private notes, written any time; never shown to the student.
    notes: { type: String, trim: true, maxlength: 4000 },
    actionItems: { type: [actionItemSchema], default: [] },
    completedAt: Date,
    // Which reminders were already sent, so each goes out once.
    remindersSent: {
      type: [{ type: String, enum: Object.values(APPOINTMENT_REMINDERS) }],
      default: [],
    },
  },
  schemaOptions(),
)
appointmentSchema.plugin(requestPlugin)

appointmentSchema.pre('validate', function () {
  if (this.startTime && this.endTime && this.endTime <= this.startTime) {
    this.invalidate('endTime', 'End time must be after start time')
  }
  if (this.status === APPOINTMENT_STATUS.CANCELLED && !this.cancelReason) {
    this.invalidate('cancelReason', 'A reason is required to cancel an appointment')
  }
  if (this.status === APPOINTMENT_STATUS.COMPLETED) this.completedAt ??= new Date()
})

// One appointment per Advisor time: booked and completed ones hold the time,
// cancelled ones free it again.
const TIME_HOLDING_STATUSES = [APPOINTMENT_STATUS.BOOKED, APPOINTMENT_STATUS.COMPLETED]
appointmentSchema.index(
  { advisor: 1, date: 1, startTime: 1 },
  {
    unique: true,
    name: 'advisor_time_held',
    partialFilterExpression: { status: { $in: TIME_HOLDING_STATUSES } },
  },
)
appointmentSchema.index({ student: 1, date: -1 })
appointmentSchema.index({ term: 1, date: 1, status: 1 })

export default mongoose.model('Appointment', appointmentSchema)
