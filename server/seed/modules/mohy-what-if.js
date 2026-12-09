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

// Owner: Mohy (MS3 What-if). Three fixture students, searchable by "MS3 What-if", for
// the what-if demo and Postman collection. Full seed only (not --eval). Additive: each
// is created only when missing. Every CSEN course below the student's semester is
// passed except what `records` overrides; completedHours is every graded course's
// hours (W1). All three are Rania Fathy's advising students.
//
// 93-93001 (semester 7, GPA 3.72, on probation): three failures, so not
//   bachelor-eligible. Retaking CSEN 501 with an A flips both probation (3.59) and
//   eligibility; an F in CSEN 701 keeps them on probation (allowance 18).
// 93-93002 (semester 5, GPA 3.68, 133 hours): near the 3.70 line. An F in CSEN 605
//   (3.72) or CSEN 501 puts them on probation; a D does not.
// 93-93003 (semester 7, GPA 2.50): one course from bachelor eligibility. Passing
//   CSEN 604 (in progress) completes semesters 1-6.

const { CURRENT, FAILED } = COURSE_RECORD_STATUS
const THIS_TERM = ['2026/2027', RECORD_SEASONS.WINTER]

export const WHAT_IF_FIXTURES = Object.freeze([
  {
    label: 'probation-and-retakes',
    fullName: 'MS3 What-if Retakes',
    email: 'ms3.what-if@student.guc.edu.eg',
    studentId: '93-93001',
    semester: 7,
    gpa: 3.72,
    standing: ACADEMIC_STANDING.PROBATION,
    reasons: [ADVISING_REASONS.PROBATION, ADVISING_REASONS.MORE_THAN_TWO_FAILED],
    records: [
      ['CSEN 501', FAILED],
      ['CSEN 605', FAILED],
      ['CSEN 603', FAILED],
      ['CSEN 701', CURRENT, ...THIS_TERM],
      ['CSEN 703', CURRENT, ...THIS_TERM],
    ],
  },
  {
    label: 'near-probation',
    fullName: 'MS3 What-if Near Probation',
    email: 'ms3.what-if.near@student.guc.edu.eg',
    studentId: '93-93002',
    semester: 5,
    gpa: 3.68,
    standing: ACADEMIC_STANDING.GOOD,
    reasons: [],
    records: [
      ['CSEN 501', CURRENT, ...THIS_TERM],
      ['CSEN 605', CURRENT, ...THIS_TERM],
    ],
  },
  {
    label: 'one-from-bachelor',
    fullName: 'MS3 What-if One Course Left',
    email: 'ms3.what-if.bachelor@student.guc.edu.eg',
    studentId: '93-93003',
    semester: 7,
    gpa: 2.5,
    standing: ACADEMIC_STANDING.GOOD,
    reasons: [],
    records: [
      ['CSEN 604', CURRENT, ...THIS_TERM],
      ['CSEN 701', CURRENT, ...THIS_TERM],
    ],
  },
])
export const WHAT_IF_ADVISOR_EMAIL = 'rania.fathy@guc.edu.eg'

export default async function seedWhatIfFixtures() {
  const advisor = await User.findOne({ email: WHAT_IF_ADVISOR_EMAIL, role: ROLES.ADVISOR })
  if (!advisor) throw new Error(`MS3 What-if seed requires the advisor ${WHAT_IF_ADVISOR_EMAIL}`)
  const list = await Course.find().select('code creditHours courseType curriculum')
  const courses = Object.fromEntries(list.map((course) => [course.code, course]))
  const hoursOf = (id) => list.find((course) => course._id.equals(id)).creditHours
  const passwordHash = await bcrypt.hash('Password123', 10)

  let created = 0
  for (const spec of WHAT_IF_FIXTURES) {
    if (await User.exists({ email: spec.email })) continue
    const student = new User({
      fullName: spec.fullName,
      email: spec.email,
      passwordHash,
      role: ROLES.ADVISING_STUDENT,
      studentId: spec.studentId,
      accountStatus: ACCOUNT_STATUS.ACTIVE,
      major: MAJORS.CSEN,
      currentSemester: spec.semester,
      gpa: spec.gpa,
      academicStanding: spec.standing,
      advisingReasons: spec.reasons,
      assignedAdvisor: advisor._id,
    })
    const records = recordDocs(spec, { student, courses })
    student.completedHours = records
      .filter((record) => record.grade != null)
      .reduce((sum, record) => sum + hoursOf(record.course), 0)
    await student.save()
    await AcademicRecord.create(records)
    created += 1
  }
  return created
}
