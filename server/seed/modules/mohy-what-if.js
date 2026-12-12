import bcrypt from 'bcryptjs'
import mongoose from 'mongoose'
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
// the what-if demo and Postman collection. Full seed (mohy.js) and evaluation seed (goda.js). Additive: each
// is created only when missing. Every CSEN course below the student's semester is
// passed except what `records` overrides; completedHours is every graded course's
// hours (W1). All three are Rania Fathy's advising students.
//
// 93-93001 (semester 7, GPA 3.72, on probation): three failures, so not
//   bachelor-eligible. Retaking CSEN 501 with an A flips both probation (3.59) and
//   eligibility; an F in CSEN 701 keeps them on probation (allowance 18).
// 93-93002 (semester 5, GPA 3.68, 129 hours): near the 3.70 line. An F in CSEN 605
//   (3.72) or CSEN 501 puts them on probation; a D does not. CSEN 403 (4h) was
//   unattended, so "out of advising" needs it passed (a D keeps them at 3.69).
// 93-93003 (semester 7, GPA 2.50): one course from bachelor eligibility. Passing
//   CSEN 604 (in progress) completes semesters 1-6.
// Suggestion goals (step 3): 93001 off probation, 93002 out of advising, 93003
// bachelor eligible.

const { CURRENT, FAILED, UNATTENDED } = COURSE_RECORD_STATUS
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
    reasons: [ADVISING_REASONS.UNATTENDED_COURSES],
    records: [
      ['CSEN 403', UNATTENDED],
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

// Step 3 difficulty data: graded records from past students (synthetic student IDs
// with no account, so no list, page or other student's history shows them). Each
// course gets HISTORY_STUDENTS records; with base.js's records this makes CSEN 501 and
// CSEN 603 hard and CSEN 605, 604 and 403 easy. [grade, count] pairs, 5.0 = failed.
export const HISTORY_STUDENTS = 60
export const WHAT_IF_HISTORY = Object.freeze({
  'CSEN 501': [
    [5.0, 30],
    [3.3, 15],
    [4.0, 15],
  ],
  'CSEN 603': [
    [5.0, 25],
    [3.7, 20],
    [3.0, 15],
  ],
  'CSEN 605': [
    [1.0, 30],
    [1.3, 20],
    [1.7, 10],
  ],
  'CSEN 604': [
    [0.7, 30],
    [1.3, 30],
  ],
  'CSEN 403': [
    [1.0, 40],
    [1.7, 20],
  ],
})
const HISTORY_ID_PREFIX = '9393000000000000'
export const historyStudentId = (n) =>
  new mongoose.Types.ObjectId(HISTORY_ID_PREFIX + n.toString(16).padStart(8, '0'))

export function historyRecordDocs(courses) {
  const docs = []
  for (const [code, spread] of Object.entries(WHAT_IF_HISTORY)) {
    if (!courses[code]) throw new Error(`MS3 What-if seed requires the course ${code}`)
    const grades = spread.flatMap(([grade, count]) => Array(count).fill(grade))
    if (grades.length !== HISTORY_STUDENTS)
      throw new Error(`${code}: history must have ${HISTORY_STUDENTS} grades`)
    grades.forEach((grade, n) =>
      docs.push({
        student: historyStudentId(n + 1),
        course: courses[code]._id,
        academicYear: '2024/2025',
        season: RECORD_SEASONS.WINTER,
        status: grade > 4.0 ? FAILED : COURSE_RECORD_STATUS.PASSED,
        grade,
      }),
    )
  }
  return docs
}

export default async function seedWhatIfFixtures() {
  const advisor = await User.findOne({ email: WHAT_IF_ADVISOR_EMAIL, role: ROLES.ADVISOR })
  if (!advisor) throw new Error(`MS3 What-if seed requires the advisor ${WHAT_IF_ADVISOR_EMAIL}`)
  const list = await Course.find().select('code creditHours courseType curriculum')
  const courses = Object.fromEntries(list.map((course) => [course.code, course]))
  const hoursOf = (id) => list.find((course) => course._id.equals(id)).creditHours
  const passwordHash = await bcrypt.hash('Password123', 10)

  if (!(await AcademicRecord.exists({ student: historyStudentId(1) }))) {
    await AcademicRecord.create(historyRecordDocs(courses))
  }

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
