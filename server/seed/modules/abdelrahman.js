import { ACCOUNT_STATUS, ROLES } from '../../constants/index.js'

// Owner: Abdelrahman. Extra seed data for the student directory and advisor
// student list (reqs 6–10, 50–53). Sprint 2 request/history fixtures are owned
// by the shared base seed so every feature branch sees the same records.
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
