import bcrypt from 'bcryptjs'
import {
  ACADEMIC_STANDING,
  ACCOUNT_STATUS,
  ADVISING_REASONS,
  COURSE_RECORD_STATUS,
  MAJORS,
  RECORD_SEASONS,
  ROLES,
} from '../../constants/index.js'
import { AcademicRecord, Course, User } from '../../models/index.js'

// Owner: Mohy (MS3 Recovery). Two fixture students, searchable by "MS3 Recovery", for
// the recovery-plan Postman collection. Full seed only (not --eval). Additive: each is
// created only when missing. Both are Rania Fathy's advising students; no plan is
// seeded, so Postman creates, accepts, grades and completes one each run.
//
// 95-95001 (semester 6, GPA 3.90 over 80 hours, on probation, allowance 23):
//   CSEN 501 failed (6h), CSEN 604 and DMET 602 in progress (4h each).
//   Best grade everywhere → 3.32, so a 3.0 target is unreachable and 3.6 is fine.
//   Target B in all three → 3.52. Mid-term F in CSEN 604 → 3.66 (off track);
//   then A in CSEN 604 → 3.48 (on track).
// 95-95002 (semester 6, GPA 2.50): not on probation → 409.

export const RECOVERY_ADVISOR_EMAIL = 'rania.fathy@guc.edu.eg'
const { CURRENT, FAILED } = COURSE_RECORD_STATUS

export const RECOVERY_FIXTURES = Object.freeze([
  {
    fullName: 'MS3 Recovery Probation',
    email: 'ms3.recovery@student.guc.edu.eg',
    studentId: '95-95001',
    gpa: 3.9,
    standing: ACADEMIC_STANDING.PROBATION,
    reasons: [ADVISING_REASONS.PROBATION],
    records: [
      ['CSEN 501', FAILED, '2025/2026', RECORD_SEASONS.WINTER, 5.0],
      ['CSEN 604', CURRENT, '2026/2027', RECORD_SEASONS.WINTER, null],
      ['DMET 602', CURRENT, '2026/2027', RECORD_SEASONS.WINTER, null],
    ],
  },
  {
    fullName: 'MS3 Recovery Good Standing',
    email: 'ms3.recovery.good@student.guc.edu.eg',
    studentId: '95-95002',
    gpa: 2.5,
    standing: ACADEMIC_STANDING.GOOD,
    reasons: [ADVISING_REASONS.MORE_THAN_TWO_FAILED],
    records: [],
  },
])

export default async function seedRecoveryFixtures() {
  const advisor = await User.findOne({ email: RECOVERY_ADVISOR_EMAIL, role: ROLES.ADVISOR })
  if (!advisor) throw new Error(`MS3 Recovery seed requires the Advisor ${RECOVERY_ADVISOR_EMAIL}`)
  const codes = [...new Set(RECOVERY_FIXTURES.flatMap((s) => s.records.map(([code]) => code)))]
  const courses = Object.fromEntries(
    (await Course.find({ code: { $in: codes } }).select('code')).map((c) => [c.code, c]),
  )
  for (const code of codes) {
    if (!courses[code]) throw new Error(`MS3 Recovery seed requires the course ${code}`)
  }
  const passwordHash = await bcrypt.hash('Password123', 10)

  for (const spec of RECOVERY_FIXTURES) {
    let student = await User.findOne({ email: spec.email })
    if (!student) {
      student = await User.create({
        fullName: spec.fullName,
        email: spec.email,
        passwordHash,
        role: ROLES.ADVISING_STUDENT,
        studentId: spec.studentId,
        accountStatus: ACCOUNT_STATUS.ACTIVE,
        major: MAJORS.CSEN,
        currentSemester: 6,
        gpa: spec.gpa,
        completedHours: 80,
        academicStanding: spec.standing,
        advisingReasons: spec.reasons,
        assignedAdvisor: advisor._id,
      })
    }
    if (student.studentId !== spec.studentId) {
      throw new Error(
        `MS3 Recovery fixture email is already used by another account: ${spec.email}`,
      )
    }
    if (!(await AcademicRecord.exists({ student: student._id }))) {
      for (const [code, status, academicYear, season, grade] of spec.records) {
        await AcademicRecord.create({
          student: student._id,
          course: courses[code]._id,
          academicYear,
          season,
          status,
          grade,
        })
      }
    }
  }
  return true
}
