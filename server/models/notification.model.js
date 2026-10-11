import mongoose from 'mongoose'
import { NOTIFICATION_TYPES } from '../constants/index.js'
import { schemaOptions } from './schemas/schema-options.js'

const { ObjectId } = mongoose.Schema.Types

// In-app notification (req 5; Sprint 2 reqs 117, 119-121).
const notificationSchema = new mongoose.Schema(
  {
    user: { type: ObjectId, ref: 'User', required: true },
    type: { type: String, enum: Object.values(NOTIFICATION_TYPES), required: true },
    title: { type: String, required: true, trim: true },
    message: { type: String, required: true, trim: true },
    // In-app path to open, e.g. "/my-schedule".
    link: { type: String, trim: true },
    read: { type: Boolean, default: false },
    readAt: Date,
  },
  schemaOptions(),
)

notificationSchema.index({ user: 1, read: 1, createdAt: -1 })

export default mongoose.model('Notification', notificationSchema)
