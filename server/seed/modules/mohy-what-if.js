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
import { recordDocs } from './mohy-eligible-courses.js'

// Owner: Mohy (MS3 What-if). One fixture student, searchable by "MS3 What-if", for
// the what-if Postman collection. Full seed only (not --eval). Additive: created only
// when missing.
//
// Semester 7 CSEN (judged for semester 8: allowance 24, 18 on probation). Every
// semester 1-6 course passed except three failures (so not bachelor-eligible: max 2);
// CSEN 701 and CSEN 703 in progress. Stored GPA 3.72 (on probation); completedHours
// is every graded course's hours (W1). A good CSEN 501 retake flips both probation and
// eligibility; an F in CSEN 701 keeps the student on probation.

export const WHAT_IF_FIXTURE = Object.freeze({
  label: 'ms3-what-if',
  fullName: 'MS3 What-if Student',
  email: 'ms3.what-if@student.guc.edu.eg',
  studentId: '93-93001',
  advisorEmail: 'rania.fathy@guc.edu.eg',
  semester: 7,
  gpa: 3.72,
  records: [
    ['CSEN 501', COURSE_RECORD_STATUS.FAILED],
    ['CSEN 605', COURSE_RECORD_STATUS.FAILED],
    ['CSEN 603', COURSE_RECORD_STATUS.FAILED],
    ['CSEN 701', COURSE_RECORD_STATUS.CURRENT, '2026/2027', RECORD_SEASONS.WINTER],
    ['CSEN 703', COURSE_RECORD_STATUS.CURRENT, '2026/2027', RECORD_SEASONS.WINTER],
  ],
})

export default async function seedWhatIfFixtures() {
  const spec = WHAT_IF_FIXTURE
  const advisor = await User.findOne({ email: spec.advisorEmail, role: ROLES.ADVISOR })
  if (!advisor) throw new Error(`MS3 What-if seed requires the advisor ${spec.advisorEmail}`)
  if (await User.exists({ email: spec.email })) return false

  const list = await Course.find().select('code creditHours courseType curriculum')
  const courses = Object.fromEntries(list.map((course) => [course.code, course]))
  const student = new User({
    fullName: spec.fullName,
    email: spec.email,
    passwordHash: await bcrypt.hash('Password123', 10),
    role: ROLES.ADVISING_STUDENT,
    studentId: spec.studentId,
    accountStatus: ACCOUNT_STATUS.ACTIVE,
    major: MAJORS.CSEN,
    currentSemester: spec.semester,
    gpa: spec.gpa,
    academicStanding: ACADEMIC_STANDING.PROBATION,
    advisingReasons: [ADVISING_REASONS.PROBATION, ADVISING_REASONS.MORE_THAN_TWO_FAILED],
    assignedAdvisor: advisor._id,
  })
  const records = recordDocs(spec, { student, courses })
  const hoursOf = (id) => list.find((course) => course._id.equals(id)).creditHours
  student.completedHours = records
    .filter((record) => record.grade != null)
    .reduce((sum, record) => sum + hoursOf(record.course), 0)
  await student.save()
  await AcademicRecord.create(records)
  return true
}
