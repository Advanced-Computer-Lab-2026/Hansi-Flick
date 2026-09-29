import mongoose from 'mongoose'
import { schemaOptions } from './schemas/schema-options.js'

// One-time password for password reset (req 2). Only the hash is stored.
const otpSchema = new mongoose.Schema(
  {
    email: { type: String, required: true, lowercase: true, trim: true },
    codeHash: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    used: { type: Boolean, default: false },
    // Wrong guesses so far; the auth controller caps these.
    attempts: { type: Number, default: 0, min: 0 },
  },
  schemaOptions(),
)

// MongoDB deletes each code automatically once expiresAt passes.
otpSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })
otpSchema.index({ email: 1, used: 1 })

export default mongoose.model('Otp', otpSchema)
