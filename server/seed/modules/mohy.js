import { pathToFileURL } from 'node:url'
import { DAYS, PREFERENCE_CATEGORIES, ROLES } from '../../constants/index.js'
import { Preference, Term, User } from '../../models/index.js'
import seedAcademicHistory from './mohy-academic-history.js'

// Owner: Mohy. Extra seed data for the Student Workspace: academic history, transcripts, advising tabs (reqs 54–56, 58, 61).
// Runs after seed/base.js; `base` holds everything base created (see the end of
// base.js): users, terms, courses, offerings, templates, schedules and wallets.
// Add only what your pages need that base doesn't already provide.
export default async function seed(base) {
  if (base) await seedAcademicHistory(base)
  // Yasmin exercises all read-only fields and multiple time ranges. Karim keeps
  // the base's no-preferences state. Never overwrite a req 57 submission.
  // With no base, add the same example to an already seeded database.
  const student = base
    ? base.users.advisingStudents.find((user) => user.studentId === '58-11562')
    : await User.findOne({ studentId: '58-11562', role: ROLES.ADVISING_STUDENT })
  if (!student) throw new Error('Student Workspace seed requires Yasmin Tarek')
  const term = base ? base.terms.current : await Term.findCurrent()
  if (!term) throw new Error('Student Workspace seed requires an academic term')
  if (await Preference.exists({ student: student._id, term: term._id })) return false
  await Preference.create({
    student: student._id,
    term: term._id,
    preferredDays: [DAYS.TUESDAY, DAYS.SUNDAY],
    avoidedDays: [DAYS.SATURDAY],
    desiredDaysOff: [DAYS.THURSDAY],
    preferredTimeRanges: [
      { day: DAYS.SUNDAY, startTime: '08:15', endTime: '13:15' },
      { startTime: '10:00', endTime: '14:00' },
    ],
    avoidedTimeRanges: [
      { day: DAYS.WEDNESDAY, startTime: '15:45', endTime: '17:15' },
      { startTime: '17:15', endTime: '18:45' },
    ],
    preferredGroups: [3, 1],
    priorities: [
      PREFERENCE_CATEGORIES.DESIRED_DAYS_OFF,
      PREFERENCE_CATEGORIES.AVOIDED_TIME_RANGES,
      PREFERENCE_CATEGORIES.PREFERRED_GROUPS,
      PREFERENCE_CATEGORIES.PREFERRED_DAYS,
      PREFERENCE_CATEGORIES.PREFERRED_TIME_RANGES,
      PREFERENCE_CATEGORIES.AVOIDED_DAYS,
    ],
    note: 'Please keep Thursdays free when feasible.\nEarlier slots help with my commute.',
  })
  return true
}

// Run only Mohy's additive fixture, without invoking the database reset runner.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { default: env } = await import('../../config/env.js')
  const { connectDB, disconnectDB } = await import('../../config/db.js')
  try {
    if (!env.isDevelopment || env.mongoDb !== 'acl_mohy') {
      throw new Error('This fixture command only runs in development against acl_mohy')
    }
    await connectDB()
    const created = await seed()
    console.log(
      created ? 'Added Yasmin’s current-term preferences.' : 'Existing submission preserved.',
    )
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  } finally {
    await disconnectDB()
  }
}
