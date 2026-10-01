import { DAYS, PREFERENCE_CATEGORIES, ROLES } from '../../constants/index.js'
import { Preference, Wallet } from '../../models/index.js'

// Owner: Galaby. Extra seed data for my advisor, preferences and wallet (reqs 15, 57, 89).
// Base seed already creates wallets and two preference examples. This module
// adds a first-use preference for the seeded login student without duplicating
// the unique student/term preference record.
export default async function seed(base) {
  const student = base.users.advisingStudents.find((user) => user.role === ROLES.ADVISING_STUDENT)
  if (!student) throw new Error('Student-self seed requires an advising student')

  const term = base.terms.current
  const existingPreference = await Preference.findOne({ student: student._id, term: term._id })
  if (!existingPreference) {
    await Preference.create({
      student: student._id,
      term: term._id,
      preferredDays: [DAYS.SUNDAY, DAYS.TUESDAY],
      desiredDaysOff: [DAYS.THURSDAY],
      preferredGroups: [1, 2],
      priorities: [
        PREFERENCE_CATEGORIES.DESIRED_DAYS_OFF,
        PREFERENCE_CATEGORIES.PREFERRED_DAYS,
        PREFERENCE_CATEGORIES.PREFERRED_GROUPS,
      ],
      note: 'Prefer an earlier schedule when possible.',
    })
  }

  // Keep this explicit in the module even though base currently creates a
  // wallet for every advising student, so the page remains usable if that
  // shared fixture changes later.
  const wallet = await Wallet.findOne({ student: student._id })
  if (!wallet) await Wallet.create({ student: student._id, balance: 0, currency: 'EGP' })
}
