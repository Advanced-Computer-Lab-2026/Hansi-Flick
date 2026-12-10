import { pathToFileURL } from 'node:url'
import bcrypt from 'bcryptjs'
import mongoose from 'mongoose'
import {
  ACCOUNT_STATUS,
  COURSE_RECORD_STATUS,
  COURSE_TYPES,
  DAYS,
  MAJORS,
  PREFERENCE_CATEGORIES,
  RECORD_SEASONS,
  ROLES,
} from '../../constants/index.js'
import { AcademicRecord, Course, Preference, Term, User } from '../../models/index.js'
import seedAcademicHistory from './mohy-academic-history.js'
// Req 59 (Mohy): start
import {
  ACADEMIC_STANDING,
  ADVISING_REASONS,
  EMAIL_DOMAINS,
  PROBATION_GPA_THRESHOLD,
} from '../../constants/index.js'
// Req 59 (Mohy): end
// Req 60 (Mohy): start
import seedBachelorProjectFixtures from './mohy-bachelor-project.js'
// Req 60 (Mohy): end
// Req 62 (Mohy)
import seedDraftScheduleFixtures from './mohy-draft-schedule.js'
// End Req 62 (Mohy)
// Req 63 (Mohy)
import seedMandatoryCourseFixtures from './mohy-mandatory-courses.js'
// End Req 63 (Mohy)
// Req 70 (Mohy)
import seedEligibleCourseFixtures from './mohy-eligible-courses.js'
// End Req 70 (Mohy)
// Req 64 (Mohy)
import seedMandatoryRemovalFixtures from './mohy-mandatory-removal.js'
// End Req 64 (Mohy)
// MS3 Recovery (Mohy)
import seedRecoveryFixtures from './mohy-recovery.js'
// End MS3 Recovery (Mohy)
// MS3 What-if (Mohy)
import seedWhatIfFixtures from './mohy-what-if.js'
// End MS3 What-if (Mohy)

// Owner: Mohy. Extra seed data for the Student Workspace: academic history, transcripts, advising tabs (reqs 54–56, 58, 61).
// Runs after seed/base.js; `base` holds everything base created (see the end of
// base.js): users, terms, courses, offerings, templates, schedules and wallets.
// Add only what your pages need that base doesn't already provide.
export default async function seed(base) {
  // Req 54–56 examples need base's catalogue and terms, so they run only in the full seed.
  // They are test fixtures for the Postman collections ("Req 55 ... fixture", a test
  // course CSEN 956), so the evaluation database (npm run seed:eval) leaves them out.
  if (base && !process.argv.includes('--eval')) {
    await seedAcademicHistory(base)
    await seedTranscriptFixtures()
    // Req 59 (Mohy): start
    await seedAdvisingDetailsFixtures(base)
    // Req 59 (Mohy): end
    // Req 60 (Mohy): start
    await seedBachelorProjectFixtures()
    // Req 60 (Mohy): end
    // Req 62 (Mohy)
    await seedDraftScheduleFixtures()
    // End Req 62 (Mohy)
    // Req 63 (Mohy)
    await seedMandatoryCourseFixtures()
    // End Req 63 (Mohy)
    // Req 70 (Mohy)
    await seedEligibleCourseFixtures()
    // End Req 70 (Mohy)
    // Req 64 (Mohy)
    await seedMandatoryRemovalFixtures()
    // End Req 64 (Mohy)
    // MS3 Recovery (Mohy)
    await seedRecoveryFixtures()
    // End MS3 Recovery (Mohy)
    // MS3 What-if (Mohy)
    await seedWhatIfFixtures()
    // End MS3 What-if (Mohy)
  }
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

// Isolated synthetic students: do not append attempts to anybody's real history.
// Fixed record IDs make repeated fixture runs additive and preserve later edits.
export async function seedTranscriptFixtures() {
  const courses = await Course.find().sort({ code: 1 }).limit(2)
  if (courses.length < 2) throw new Error('Transcript fixtures require a seeded catalogue')
  const advisors = await User.find({
    role: ROLES.ADVISOR,
    accountStatus: ACCOUNT_STATUS.ACTIVE,
  }).sort({ _id: 1 })
  const passwordHash = await bcrypt.hash('Password123', 10)
  const students = []
  for (const [index, label] of ['full', 'empty', 'inactive'].entries()) {
    const email = `req55.${label}@student.guc.edu.eg`
    let student = await User.findOne({ email })
    if (!student) {
      student = await User.create({
        fullName: `Req 55 ${label} transcript fixture`,
        email,
        passwordHash,
        studentId: `55-5500${index + 1}`,
        role: ROLES.ADVISING_STUDENT,
        accountStatus: label === 'inactive' ? ACCOUNT_STATUS.INACTIVE : ACCOUNT_STATUS.ACTIVE,
        major: MAJORS.CSEN,
        currentSemester: 3,
        assignedAdvisor: advisors[1]?._id ?? advisors[0]?._id,
      })
    }
    if (student.role !== ROLES.ADVISING_STUDENT || student.studentId !== `55-5500${index + 1}`) {
      throw new Error(`Transcript fixture email is already used by another account: ${email}`)
    }
    students.push(student)
  }
  const { WINTER, SPRING, SUMMER, FIRST_MAKEUP, SECOND_MAKEUP } = RECORD_SEASONS
  const { FAILED, PASSED, CURRENT, UNATTENDED } = COURSE_RECORD_STATUS
  const rows = [
    [WINTER, FAILED, 5, courses[0]._id],
    [WINTER, CURRENT, null, courses[1]._id],
    [SPRING, PASSED, 1.15, courses[1]._id],
    [SUMMER, UNATTENDED, null, courses[1]._id],
    [FIRST_MAKEUP, FAILED, 5, courses[0]._id],
    [SECOND_MAKEUP, PASSED, 1.3, courses[0]._id],
    [WINTER, CURRENT, null, new mongoose.Types.ObjectId('55ffff000000000000000001')],
    [SECOND_MAKEUP, PASSED, 2, courses[1]._id],
  ]
  for (const [index, [season, status, grade, course]] of rows.entries()) {
    const _id = new mongoose.Types.ObjectId(
      `5500000000000000000000${String(index + 1).padStart(2, '0')}`,
    )
    const existing = await AcademicRecord.findById(_id)
    if (existing) {
      if (String(existing.student) !== String(students[0]._id)) {
        throw new Error('Transcript fixture record ID is already used by another student')
      }
      continue
    }
    await AcademicRecord.create({
      _id,
      student: students[0]._id,
      course,
      academicYear: index === 7 ? '2024/2025' : '2025/2026',
      season,
      status,
      grade,
    })
  }
  return {
    populatedStudentId: students[0]._id,
    emptyStudentId: students[1]._id,
    inactiveStudentId: students[2]._id,
    longStudentId: await seedTranscriptPdfFixtures(passwordHash, advisors[0]?._id),
  }
}

// Req 56: isolated Unicode/long-text history; no updates to existing fixtures.
async function seedTranscriptPdfFixtures(passwordHash, assignedAdvisor) {
  const email = 'req56.long@student.guc.edu.eg'
  let student = await User.findOne({ email })
  if (!student)
    student = await User.create({
      fullName: 'José Müller — محمد أحمد علي '.repeat(8).trim(),
      email,
      passwordHash,
      studentId: '56-56001',
      role: ROLES.ADVISING_STUDENT,
      accountStatus: ACCOUNT_STATUS.ACTIVE,
      major: MAJORS.CSEN,
      currentSemester: 3,
      assignedAdvisor,
    })
  if (student.role !== ROLES.ADVISING_STUDENT || student.studentId !== '56-56001') {
    throw new Error('Req 56 fixture email is already used by another account')
  }
  const courseId = new mongoose.Types.ObjectId('560000000000000000000001')
  let course = await Course.findById(courseId)
  if (!course)
    course = await Course.create({
      _id: courseId,
      code: 'CSEN 956',
      name: 'Advanced distributed systems — Études, Δοκιμή and قواعد البيانات with practical applications '
        .repeat(3)
        .trim(),
      creditHours: 6,
      // An elective, so no student "owes" it: graduation plans count every core
      // curriculum course, and this one is created after the graduation demo student.
      courseType: COURSE_TYPES.ELECTIVE,
      curriculum: [{ major: MAJORS.CSEN, semester: null }],
    })
  if (course.code !== 'CSEN 956') throw new Error('Req 56 fixture course ID is already in use')
  const statuses = Object.values(COURSE_RECORD_STATUS)
  for (let index = 0; index < 56; index++) {
    const _id = new mongoose.Types.ObjectId(
      `5600000000000000000001${String(index).padStart(2, '0')}`,
    )
    const existing = await AcademicRecord.findById(_id)
    if (existing) {
      if (String(existing.student) !== String(student._id))
        throw new Error('Req 56 fixture record ID is already in use')
      continue
    }
    const status = statuses[index % statuses.length]
    await AcademicRecord.create({
      _id,
      student: student._id,
      course: course._id,
      academicYear: '2025/2026',
      season: Object.values(RECORD_SEASONS)[Math.floor(index / 12)],
      status,
      grade:
        status === COURSE_RECORD_STATUS.PASSED
          ? 1.3
          : status === COURSE_RECORD_STATUS.FAILED
            ? 5
            : null,
    })
  }
  return student._id
}

// Run only Mohy's additive fixtures on any development database, without the reset runner.
// Pass --transcripts for the req 55–56 fixtures; otherwise it adds Yasmin's preferences.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { default: env } = await import('../../config/env.js')
  const { connectDB, disconnectDB } = await import('../../config/db.js')
  try {
    if (!env.isDevelopment) throw new Error('This fixture command only runs in development')
    await connectDB()
    if (process.argv.includes('--transcripts')) {
      console.log(JSON.stringify(await seedTranscriptFixtures()))
    } else {
      const created = await seed()
      console.log(
        created ? 'Added Yasmin’s current-term preferences.' : 'Existing submission preserved.',
      )
    }
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  } finally {
    await disconnectDB()
  }
}

// Req 59 (Mohy): start
// Isolated synthetic students, one per case the Req 59 Postman collection checks. Every
// one is in semester 3 or above, and the evaluation database (--eval) leaves them out.
// `passedThrough` passes every course in the student's plan up to that semester, and
// `attempts` then replaces a course's attempts ([] means never taken).
const {
  PROBATION: REASON_PROBATION,
  MORE_THAN_TWO_FAILED: REASON_FAILED,
  UNATTENDED_COURSES: REASON_UNATTENDED,
  UNDECLARED_MAJOR: REASON_UNDECLARED,
  TRANSFER: REASON_TRANSFER,
} = ADVISING_REASONS
const REQ59_STATUS = COURSE_RECORD_STATUS

export const REQ59_FIXTURES = Object.freeze([
  {
    label: 'probation',
    studentId: '59-59001',
    name: 'probation at GPA 3.70',
    major: MAJORS.CSEN,
    currentSemester: 3,
    gpa: 3.7,
    advisingReasons: [REASON_PROBATION],
    passedThrough: 2,
  },
  {
    label: 'below.probation',
    studentId: '59-59002',
    name: 'just below probation at GPA 3.69',
    major: MAJORS.CSEN,
    currentSemester: 3,
    gpa: 3.69,
    advisingReasons: [REASON_TRANSFER],
    passedThrough: 2,
  },
  {
    label: 'probation.semester5',
    studentId: '59-59003',
    name: 'probation in semester 5',
    major: MAJORS.DMET,
    currentSemester: 5,
    gpa: 3.8,
    advisingReasons: [REASON_PROBATION],
    passedThrough: 4,
  },
  {
    label: 'eligible',
    studentId: '59-59004',
    name: 'bachelor eligible',
    major: MAJORS.CSEN,
    currentSemester: 7,
    gpa: 2.0,
    advisingReasons: [REASON_TRANSFER],
    passedThrough: 6,
  },
  {
    label: 'eligible.two.failed',
    studentId: '59-59005',
    name: 'eligible with 2 failed courses',
    major: MAJORS.CSEN,
    currentSemester: 7,
    gpa: 2.5,
    advisingReasons: [REASON_TRANSFER],
    passedThrough: 6,
    attempts: {
      'CSEN 102': [REQ59_STATUS.FAILED, REQ59_STATUS.CURRENT],
      'MATH 103': [REQ59_STATUS.FAILED],
    },
  },
  {
    label: 'three.failed',
    studentId: '59-59006',
    name: 'not eligible with 3 failed courses',
    major: MAJORS.CSEN,
    currentSemester: 7,
    gpa: 3.2,
    advisingReasons: [REASON_FAILED],
    passedThrough: 6,
    attempts: {
      'CSEN 102': [REQ59_STATUS.FAILED],
      'MATH 103': [REQ59_STATUS.FAILED],
      'PHYS 101': [REQ59_STATUS.FAILED],
    },
  },
  {
    label: 'rpw.missing',
    studentId: '59-59007',
    name: 'not eligible with RPW missing',
    major: MAJORS.CSEN,
    currentSemester: 7,
    gpa: 2.4,
    advisingReasons: [REASON_TRANSFER],
    passedThrough: 6,
    attempts: { 'RPW 401': [] },
  },
  {
    label: 'failed.then.passed',
    studentId: '59-59008',
    name: 'failed then passed',
    major: MAJORS.CSEN,
    currentSemester: 7,
    gpa: 2.6,
    advisingReasons: [REASON_UNATTENDED],
    passedThrough: 6,
    attempts: {
      'CSEN 102': [REQ59_STATUS.FAILED, REQ59_STATUS.PASSED],
      'CSEN 701': [REQ59_STATUS.UNATTENDED],
    },
  },
  {
    label: 'several.reasons',
    studentId: '59-59009',
    name: 'several advising reasons',
    major: MAJORS.CSEN,
    currentSemester: 4,
    gpa: 3.75,
    advisingReasons: [REASON_PROBATION, REASON_FAILED, REASON_UNATTENDED],
    passedThrough: 2,
    attempts: {
      'MATH 301': [REQ59_STATUS.FAILED],
      'PHYSt 301': [REQ59_STATUS.FAILED],
      'ELCT 301': [REQ59_STATUS.FAILED],
      'CSEN 301': [REQ59_STATUS.UNATTENDED],
    },
  },
  {
    label: 'undeclared',
    studentId: '59-59010',
    name: 'undeclared major',
    major: MAJORS.UNDECLARED,
    currentSemester: 3,
    gpa: 2.5,
    advisingReasons: [REASON_UNDECLARED],
    passedThrough: 0,
  },
  {
    label: 'no.gpa',
    studentId: '59-59011',
    name: 'no GPA recorded',
    major: MAJORS.DMET,
    currentSemester: 5,
    advisingReasons: [REASON_TRANSFER],
    passedThrough: 4,
  },
  {
    // Semester 3, so it isn't assignable to the seeded semester 7 templates.
    label: 'normal',
    studentId: '59-59012',
    name: 'normal student',
    role: ROLES.NORMAL_STUDENT,
    major: MAJORS.CSEN,
    currentSemester: 3,
    gpa: 2.0,
  },
])

const REQ59_ATTEMPT_SEASONS = [
  RECORD_SEASONS.SPRING,
  RECORD_SEASONS.FIRST_MAKEUP,
  RECORD_SEASONS.SECOND_MAKEUP,
]
const REQ59_GRADES = { [REQ59_STATUS.PASSED]: 2.3, [REQ59_STATUS.FAILED]: 5 }

// Reads the plan from the catalogue passed in, not a fixed list, so eligibility matches
// what the endpoint sees in the same database.
export function buildReq59Attempts(spec, courses, terms) {
  const attempts = new Map(
    courses
      .filter(({ curriculum }) =>
        curriculum?.some(
          ({ major, semester }) =>
            major === spec.major && semester != null && semester <= spec.passedThrough,
        ),
      )
      .map(({ code }) => [code, [REQ59_STATUS.PASSED]]),
  )
  for (const [code, statuses] of Object.entries(spec.attempts ?? {})) attempts.set(code, statuses)

  return [...attempts].flatMap(([code, statuses]) => {
    const course = courses.find((entry) => entry.code === code)
    if (!course) throw new Error(`Req 59 fixture requires ${code}`)
    return statuses.map((status, index) => {
      const isCurrent = status === REQ59_STATUS.CURRENT
      return {
        course: course._id,
        academicYear: (isCurrent ? terms.current : terms.previous).academicYear,
        season: isCurrent ? terms.current.season : REQ59_ATTEMPT_SEASONS[index],
        status,
        grade: REQ59_GRADES[status] ?? null,
      }
    })
  })
}

export async function seedAdvisingDetailsFixtures(base) {
  const courses = await Course.find().select('code curriculum creditHours').lean()
  const passwordHash = await bcrypt.hash('Password123', 10)
  const creditHoursOf = new Map(courses.map((course) => [String(course._id), course.creditHours]))

  for (const spec of REQ59_FIXTURES) {
    const email = `req59.${spec.label}${EMAIL_DOMAINS.STUDENT}`
    const { studentId } = spec
    if (await User.exists({ $or: [{ studentId }, { email }] })) continue

    const role = spec.role ?? ROLES.ADVISING_STUDENT
    const isAdvising = role === ROLES.ADVISING_STUDENT
    const attempts = isAdvising ? buildReq59Attempts(spec, courses, base.terms) : []
    const passedCourses = new Set(
      attempts
        .filter(({ status }) => status === REQ59_STATUS.PASSED)
        .map(({ course }) => String(course)),
    )
    const student = await User.create({
      fullName: `Req 59 fixture: ${spec.name}`,
      email,
      passwordHash,
      studentId,
      role,
      major: spec.major,
      currentSemester: spec.currentSemester,
      ...(spec.gpa != null && { gpa: spec.gpa }),
      ...(spec.gpa >= PROBATION_GPA_THRESHOLD && { academicStanding: ACADEMIC_STANDING.PROBATION }),
      completedHours: [...passedCourses].reduce((sum, id) => sum + creditHoursOf.get(id), 0),
      ...(isAdvising && {
        advisingReasons: spec.advisingReasons,
        assignedAdvisor: base.users.advisors[0]._id,
      }),
    })
    if (attempts.length) {
      await AcademicRecord.create(attempts.map((attempt) => ({ ...attempt, student: student._id })))
    }
  }
}
// Req 59 (Mohy): end
