import { Counter } from '../models/index.js'

// The next readable reference for a prefix from REFERENCE_PREFIXES, e.g.
//   await nextReference(REFERENCE_PREFIXES.EXTRA_HOURS_REQUEST)  // 'EH-0001', 'EH-0002', ...
// The counter is increased atomically, so two requests never get the same number.
export async function nextReference(prefix) {
  const { seq } = await Counter.findOneAndUpdate(
    { _id: prefix },
    { $inc: { seq: 1 } },
    { upsert: true, new: true },
  ).lean()
  return `${prefix}-${String(seq).padStart(4, '0')}`
}
