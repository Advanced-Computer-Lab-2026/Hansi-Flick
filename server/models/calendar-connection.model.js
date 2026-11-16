import mongoose from 'mongoose'
import { CALENDAR_PROVIDERS } from '../constants/index.js'
import { schemaOptions } from './schemas/schema-options.js'

const { ObjectId } = mongoose.Schema.Types

// Owner: Goda (req 116). A student's link to a third-party calendar.
// The platform never sees the calendar password: the provider's OAuth sign-in returns
// a refresh token, which is stored encrypted and never sent to the browser.
const calendarConnectionSchema = new mongoose.Schema(
  {
    student: { type: ObjectId, ref: 'User', required: true, unique: true },
    provider: { type: String, enum: Object.values(CALENDAR_PROVIDERS), required: true },
    // The calendar account's email, shown so the student knows which account is linked.
    accountEmail: { type: String, trim: true, lowercase: true },
    // AES-256-GCM ciphertext of the provider's refresh token (calendar-sync.service.js).
    refreshToken: { type: String, required: true, select: false },
    connectedAt: { type: Date, default: Date.now },
    // The events the last sync created, so the next sync replaces them instead of
    // adding duplicates, and disconnecting can remove them.
    syncedTerm: { type: ObjectId, ref: 'Term' },
    syncedEventIds: { type: [String], default: [] },
    lastSyncedAt: Date,
    // Set while a sync runs, so two syncs at once can't both add events.
    syncLockedUntil: Date,
  },
  schemaOptions(),
)

export default mongoose.model('CalendarConnection', calendarConnectionSchema)
