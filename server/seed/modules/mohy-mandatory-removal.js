import bcrypt from 'bcryptjs'
import {
  ACADEMIC_STANDING,
  ACCOUNT_STATUS,
  ADVISING_REASONS,
  COURSE_RECORD_STATUS,
  MAJORS,
  MANDATORY_REMOVAL_REASONS,
  RECORD_SEASONS,
  REQUEST_DECISION,
  ROLES,
} from '../../constants/index.js'
import { AcademicRecord, Course, MandatoryRemovalRequest, Term, User } from '../../models/index.js'

// Owner: Mohy (req 64). Fixtures for requesting a mandatory-course removal, searchable
// by "Req 64". Full seed only (not --eval). Additive: each document is created only
// when missing. Postman (mohy-requirement-64) relies on these hours and records.
//
// 64-64001 (157 hours, 4 failed courses):
//   CSEN 701 failed in spring → 1st makeup valid; deferral rejected (157 hours).
//   CSEN 702 failed, then failed its 1st makeup → 2nd makeup rejected (4 failed);
//     no restricted partner → pair rejected.
//   MATH 103 + MATH 203 both failed → restricted pair valid for MATH 203;
//     MATH 103 already has a pending request → duplicate.
// 64-64002 (158 hours, 2 failed courses):
//   CSEN 702 failed, then failed its 1st makeup → 2nd makeup valid (2 failed).
//   CSEN 703 failed → deferral valid (158 hours).

export const REQ64_ADVISOR_EMAIL = 'rania.fathy@guc.edu.eg'
const { FAILED } = COURSE_RECORD_STATUS
const { SPRING, FIRST_MAKEUP } = RECORD_SEASONS
const YEAR = '2025/2026'

export const REQ64_STUDENTS = Object.freeze([
  {
    label: 'hours-157',
    studentId: '64-64001',
    completedHours: 157,
    records: [
      ['CSEN 701', SPRING],
      ['CSEN 702', SPRING],
      ['CSEN 702', FIRST_MAKEUP],
      ['MATH 103', SPRING],
      ['MATH 203', SPRING],
    ],
    pending: [['MATH 103', MANDATORY_REMOVAL_REASONS.RESTRICTED_PAIR]],
  },
  {
    label: 'hours-158',
    studentId: '64-64002',
    completedHours: 158,
    records: [
      ['CSEN 702', SPRING],
      ['CSEN 702', FIRST_MAKEUP],
      ['CSEN 703', SPRING],
    ],
    pending: [],
  },
])

export const req64Email = (label) => `req64.${label}@student.guc.edu.eg`
export const req64Name = (label) => `Req 64 Hours ${label.split('-')[1]}`

export default async function seedMandatoryRemovalFixtures() {
  const term = await Term.findCurrent()
  if (!term) throw new Error('Req 64 seed requires an academic term')
  const advisor = await User.findOne({ email: REQ64_ADVISOR_EMAIL, role: ROLES.ADVISOR })
  if (!advisor) throw new Error(`Req 64 seed requires the Advisor ${REQ64_ADVISOR_EMAIL}`)
  const codes = [...new Set(REQ64_STUDENTS.flatMap((s) => s.records.map(([code]) => code)))]
  const courses = Object.fromEntries(
    (await Course.find({ code: { $in: codes } }).select('code')).map((c) => [c.code, c]),
  )
  for (const code of codes) {
    if (!courses[code]) throw new Error(`Req 64 seed requires the course ${code}`)
  }
  const passwordHash = await bcrypt.hash('Password123', 10)

  for (const spec of REQ64_STUDENTS) {
    const email = req64Email(spec.label)
    let student = await User.findOne({ email })
    if (!student) {
      student = await User.create({
        fullName: req64Name(spec.label),
        email,
        passwordHash,
        role: ROLES.ADVISING_STUDENT,
        studentId: spec.studentId,
        accountStatus: ACCOUNT_STATUS.ACTIVE,
        major: MAJORS.CSEN,
        currentSemester: 9,
        gpa: 2.4,
        completedHours: spec.completedHours,
        academicStanding: ACADEMIC_STANDING.GOOD,
        advisingReasons: [ADVISING_REASONS.MORE_THAN_TWO_FAILED],
        assignedAdvisor: advisor._id,
      })
    }
    if (student.studentId !== spec.studentId) {
      throw new Error(`Req 64 fixture email is already used by another account: ${email}`)
    }

    if (!(await AcademicRecord.exists({ student: student._id }))) {
      for (const [code, season] of spec.records) {
        await AcademicRecord.create({
          student: student._id,
          course: courses[code]._id,
          academicYear: YEAR,
          season,
          status: FAILED,
          grade: 5.0,
        })
      }
    }

    for (const [code, reason] of spec.pending) {
      const filter = { student: student._id, course: courses[code]._id, term: term._id }
      if (await MandatoryRemovalRequest.exists(filter)) continue
      const request = new MandatoryRemovalRequest({
        ...filter,
        requestedBy: advisor._id,
        reason,
        explanation: `Req 64 fixture: pending removal of ${code}.`,
      })
      request.changeStatus(REQUEST_DECISION.PENDING, advisor, request.explanation)
      await request.save()
    }
  }
  return true
}
