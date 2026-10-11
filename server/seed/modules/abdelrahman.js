import { ACCOUNT_STATUS, ROLES } from '../../constants/index.js'

// Owner: Abdelrahman. Extra seed data for the student directory and advisor student list (reqs 6–10, 50–53).
// Runs after seed/base.js; `base` holds everything base created (see the end of
// base.js): users, terms, courses, offerings, templates, schedules and wallets.
// Keep directory defaults here so the feature remains safe if base data evolves.
export default async function seed(base) {
  const students = [...base.users.advisingStudents, ...base.users.normalStudents]
  if (!students.length) throw new Error('Student directory seed requires at least one student')

  for (const student of students) {
    let changed = false
    if (!student.accountStatus) {
      student.accountStatus = ACCOUNT_STATUS.ACTIVE
      changed = true
    }
    if (student.role === ROLES.ADVISING_STUDENT && !Array.isArray(student.advisingReasons)) {
      student.advisingReasons = []
      changed = true
    }
    if (changed) await student.save()
  }
}
