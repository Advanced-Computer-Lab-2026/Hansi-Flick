import mongoose from 'mongoose'

// Sequence numbers for readable references such as EH-0001 (agreed decision 5).
// Use nextReference() in utils/next-reference.js rather than this model directly.
const counterSchema = new mongoose.Schema({
  _id: { type: String, required: true },
  seq: { type: Number, default: 0 },
})

export default mongoose.model('Counter', counterSchema)
