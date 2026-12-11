import { CourseOffering } from '../../models/index.js'
import {
  DAYS,
  TIME_SLOTS,
  suggestedMeetingCount,
  MEETING_FREQUENCIES,
  SLOT_TYPES,
} from '../../constants/index.js'
import { createOffering, HOURS_FIELD } from '../../services/offerings.service.js'
import seedBuilder from './layal-builder.js'
import seedProcessing from './layal-processing.js'
import seedMakeUps from './layal-make-up.js'
import seedTestStudents from './layal-test-students.js'

// Owner: Layal. A complete, unassigned draft with multi-meeting groups, suitable
// for edit/delete/publish checks. Base already supplies used/published examples.
// This module only runs when the user explicitly runs the project's seed command.
export default async function seed(base) {
  if (!process.argv.includes('--eval')) await seedBuilder(base)
  if (!process.argv.includes('--eval')) await seedProcessing(base)
  // Everyday test students and Spring offerings (MS3 testing).
  if (!process.argv.includes('--eval')) await seedTestStudents(base)
  // Sprint 3 make-up sessions, in both seed modes.
  await seedMakeUps(base)
  const course = base.courses['MATH 103']
  const term = base.terms.current
  if (!course || !term || (await CourseOffering.exists({ course: course._id, term: term._id })))
    return
  let timeIndex = 0
  const groups = Object.entries(HOURS_FIELD)
    .filter(([, field]) => course[field] > 0)
    .map(([slotType, field]) => ({
      slotType,
      groupNumber: 1,
      ...(slotType !== SLOT_TYPES.LECTURE ? { lectureGroup: 1 } : {}),
      maxCapacity: slotType === SLOT_TYPES.LECTURE ? 250 : 25,
      meetings: Array.from({ length: suggestedMeetingCount(course[field]) }, () => {
        const time = TIME_SLOTS[timeIndex++ % TIME_SLOTS.length]
        return {
          day: DAYS.THURSDAY,
          startTime: time.startTime,
          endTime: time.endTime,
          room: 'C7.901',
          frequency: MEETING_FREQUENCIES.WEEKLY,
        }
      }),
    }))
  await createOffering({
    course: String(course._id),
    term: String(term._id),
    instructors: ['Dr. Layal Demo'],
    groups,
  })
}
