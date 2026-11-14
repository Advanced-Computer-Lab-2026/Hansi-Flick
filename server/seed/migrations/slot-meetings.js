import mongoose from 'mongoose'
import { connectDB, disconnectDB } from '../../config/db.js'
import env from '../../config/env.js'
import { MEETING_FREQUENCIES, TIME_SLOTS, suggestedMeetingCount } from '../../constants/index.js'
import { CourseOffering, Slot } from '../../models/index.js'

// One-off migration (October 2026): slots used to hold one day/startTime/endTime/
// room; now a slot (a group) holds `meetings`. Each old slot becomes a group with a
// single weekly meeting, keeping its _id, so templates and schedules that point at
// it keep working and seat counts don't change.
//
//   node server/seed/migrations/slot-meetings.js           dry run: report only
//   node server/seed/migrations/slot-meetings.js --apply   make the changes
//
// It never invents meeting times or lecture groups. Groups with fewer meetings than
// their course's hours suggest are listed as a hint, and tutorial and lab groups
// still need their lecture group set before they can be edited again.
// You don't need this after `npm run seed`, which builds the new shape directly.

const apply = process.argv.includes('--apply')
const OLD_INDEX = 'term_1_day_1_room_1'
const HOURS_FIELD = { lecture: 'lectureHours', tutorial: 'tutorialHours', lab: 'labHours' }
const isStandardSlot = (start, end) =>
  TIME_SLOTS.some((slot) => slot.startTime === start && slot.endTime === end)

if (!env.mongoDb.startsWith('acl_')) {
  console.error(`MONGO_DB is "${env.mongoDb}". Run this only on an acl_<name> database.`)
  process.exit(1)
}

try {
  await connectDB()
  const slots = mongoose.connection.db.collection('slots')
  const old = await slots.find({ day: { $exists: true }, meetings: { $exists: false } }).toArray()
  console.log(
    `${apply ? 'Migrating' : 'Dry run:'} ${old.length} one-meeting slots in ${env.mongoDb}`,
  )

  const nonStandard = old.filter((slot) => !isStandardSlot(slot.startTime, slot.endTime))
  for (const slot of nonStandard) {
    console.warn(
      `  ! ${slot._id}: ${slot.day} ${slot.startTime}-${slot.endTime} is not one of the five daily slots; fix it before saving this group again`,
    )
  }

  if (apply && old.length) {
    await slots.bulkWrite(
      old.map((slot) => ({
        updateOne: {
          filter: { _id: slot._id },
          update: {
            $set: {
              meetings: [
                {
                  day: slot.day,
                  startTime: slot.startTime,
                  endTime: slot.endTime,
                  room: slot.room,
                  frequency: MEETING_FREQUENCIES.WEEKLY,
                },
              ],
            },
            $unset: { day: '', startTime: '', endTime: '', room: '' },
          },
        },
      })),
    )
    const indexes = await slots.indexes()
    if (indexes.some((index) => index.name === OLD_INDEX)) await slots.dropIndex(OLD_INDEX)
    await Slot.createIndexes()
    console.log(`  Converted ${old.length} slots; ids unchanged. Index updated.`)
  }

  // Groups with fewer meetings than their course's hours suggest (a hint only).
  const all = apply ? await Slot.find().lean() : old.map((s) => ({ ...s, meetings: [s] }))
  const offerings = await CourseOffering.find({ _id: { $in: all.map((s) => s.offering) } })
    .populate('course', 'code lectureHours tutorialHours labHours')
    .lean()
  const courseOf = new Map(offerings.map((o) => [String(o._id), o.course]))
  const short = all.filter((slot) => {
    const course = courseOf.get(String(slot.offering))
    return (
      course && slot.meetings.length < suggestedMeetingCount(course[HOURS_FIELD[slot.slotType]])
    )
  })
  if (short.length) {
    console.log(`\n${short.length} groups may need more meetings (check with the instructor):`)
    for (const slot of short) {
      const course = courseOf.get(String(slot.offering))
      console.log(
        `  ${course.code} ${slot.slotType} group ${slot.groupNumber}: ${slot.meetings.length} of ${suggestedMeetingCount(course[HOURS_FIELD[slot.slotType]])} suggested meetings`,
      )
    }
  }
  if (!apply) console.log('\nNothing changed. Run again with --apply to migrate.')
} catch (error) {
  console.error('Migration failed:', error)
  process.exitCode = 1
} finally {
  await disconnectDB()
}
