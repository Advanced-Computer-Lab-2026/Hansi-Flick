import mongoose from 'mongoose'

const { ObjectId } = mongoose.Schema.Types

// One status change of a request: the new status, who made it, when, and an optional
// note. Every Sprint 2 request keeps this list (agreed decision 8; reqs 95, 102).
const historyEntrySchema = new mongoose.Schema(
  {
    status: { type: String, required: true },
    by: { type: ObjectId, ref: 'User' },
    at: { type: Date, default: Date.now },
    note: { type: String, trim: true, maxlength: 1000 },
  },
  { _id: false },
)

// Fields and one method shared by every Sprint 2 request model:
//   decidedBy, decidedAt, responseNote  the same names everywhere (agreed decision 7),
//                                       so the dashboard (req 122) reads all requests alike
//   history                             every status change (agreed decision 8)
//   request.changeStatus(status, user, note, field = 'status')
//                                       sets the status field and adds a history entry;
//                                       call save() afterwards
// Usage in a model: schema.plugin(requestPlugin)
export default function requestPlugin(schema) {
  schema.add({
    decidedBy: { type: ObjectId, ref: 'User' },
    decidedAt: Date,
    responseNote: { type: String, trim: true, maxlength: 1000 },
    history: { type: [historyEntrySchema], default: [] },
  })

  schema.methods.changeStatus = function (status, user, note, field = 'status') {
    this.set(field, status)
    this.history.push({ status, by: user?._id ?? user, note })
    return this
  }
}
