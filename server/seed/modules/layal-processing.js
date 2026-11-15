import mongoose from 'mongoose'
import { Slot, StudentSchedule } from '../../models/index.js'
import { SLOT_TYPES } from '../../constants/index.js'
import seedBuilder from './layal-builder.js'

// Dedicated real schedule for the complete review/process/reopen flow. Reserves
// seats once and leaves subsequent user changes intact on repeated fixture runs.
export default async function seedProcessing(base, options = {}) {
  const fixture = await seedBuilder(base, {
    email: 'layal.processing@student.guc.edu.eg',
    studentId: '79-82001',
    fullName: 'Layal schedule processing example',
    ...options,
  })
  if (!fixture.created) return fixture
  const session = await mongoose.startSession()
  try {
    await session.withTransaction(async () => {
      const schedule = await StudentSchedule.findOne({
        student: fixture.studentId,
        term: fixture.termId,
      })
        .session(session)
        .populate('entries.course')
      const entry = schedule.entries[0],
        course = entry.course
      const slots = await Slot.find({ offering: entry.offering })
        .session(session)
        .sort({ groupNumber: 1 })
        .lean()
      const lecture =
        course.lectureHours > 0
          ? slots.find(
              (slot) =>
                slot.slotType === SLOT_TYPES.LECTURE && slot.assignedCount < slot.maxCapacity,
            )
          : null
      const tutorial =
        course.tutorialHours > 0
          ? slots.find(
              (slot) =>
                slot.slotType === SLOT_TYPES.TUTORIAL &&
                slot.assignedCount < slot.maxCapacity &&
                (!lecture || slot.lectureGroup === lecture.groupNumber),
            )
          : null
      const lab =
        course.labHours > 0
          ? slots.find(
              (slot) =>
                slot.slotType === SLOT_TYPES.LAB &&
                slot.assignedCount < slot.maxCapacity &&
                (!lecture || slot.lectureGroup === lecture.groupNumber) &&
                (!tutorial ||
                  (slot.groupNumber === tutorial.groupNumber &&
                    slot.lectureGroup === tutorial.lectureGroup)),
            )
          : null
      if (
        (course.lectureHours > 0 && !lecture) ||
        (course.tutorialHours > 0 && !tutorial) ||
        (course.labHours > 0 && !lab)
      )
        throw new Error('No matching available groups for the processing example')
      const chosen = [lecture, tutorial, lab].filter(Boolean)
      for (const slot of chosen) {
        const result = await Slot.updateOne(
          { _id: slot._id, $expr: { $lt: ['$assignedCount', '$maxCapacity'] } },
          { $inc: { assignedCount: 1 } },
          { session },
        )
        if (result.modifiedCount !== 1)
          throw new Error('A processing example seat was taken concurrently')
      }
      entry.slots = chosen.map((slot) => slot._id)
      await schedule.save({ session })
    })
    return fixture
  } finally {
    await session.endSession()
  }
}
