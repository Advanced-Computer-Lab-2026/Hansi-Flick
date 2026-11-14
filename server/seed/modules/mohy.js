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
// Req 62 (Mohy)
import seedDraftScheduleFixtures from './mohy-draft-schedule.js'
// End Req 62 (Mohy)
// Req 63 (Mohy)
import seedMandatoryCourseFixtures from './mohy-mandatory-courses.js'
// End Req 63 (Mohy)
// Req 70 (Mohy)
import seedEligibleCourseFixtures from './mohy-eligible-courses.js'
// End Req 70 (Mohy)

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
    // Req 62 (Mohy)
    await seedDraftScheduleFixtures()
    // End Req 62 (Mohy)
    // Req 63 (Mohy)
    await seedMandatoryCourseFixtures()
    // End Req 63 (Mohy)
    // Req 70 (Mohy)
    await seedEligibleCourseFixtures()
    // End Req 70 (Mohy)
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
      courseType: COURSE_TYPES.CORE,
      curriculum: [{ major: MAJORS.CSEN, semester: 3 }],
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
