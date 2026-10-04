import { pathToFileURL } from 'node:url'
import bcrypt from 'bcryptjs'
import mongoose from 'mongoose'
import {
  ACCOUNT_STATUS,
  COURSE_RECORD_STATUS,
  COURSE_TYPES,
  MAJORS,
  RECORD_SEASONS,
  ROLES,
} from '../../constants/index.js'
import { AcademicRecord, Course, User } from '../../models/index.js'

// Owner: Mohy. Additive Requirement 55 transcript fixtures.
export default async function seed() {
  return seedTranscriptFixtures()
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

// Run only Mohy's additive fixture, without invoking the database reset runner.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { default: env } = await import('../../config/env.js')
  const { connectDB, disconnectDB } = await import('../../config/db.js')
  try {
    if (!env.isDevelopment || env.mongoDb !== 'acl_mohy') {
      throw new Error('This fixture command only runs in development against acl_mohy')
    }
    await connectDB()
    console.log(JSON.stringify(await seedTranscriptFixtures()))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  } finally {
    await disconnectDB()
  }
}
