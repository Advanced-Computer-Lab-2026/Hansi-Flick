import bcrypt from 'bcryptjs'
import {
  ACADEMIC_STANDING,
  ACCOUNT_STATUS,
  ADVISING_REASONS,
  COURSE_RECORD_STATUS,
  MAJORS,
  RECORD_SEASONS,
  ROLES,
  SCHEDULE_STATUS,
} from '../../constants/index.js'
import * as models from '../../models/index.js'
import { ENGLISH_COURSE_CODES } from '../../services/advising-details.service.js'

// Owner: Mohy (req 60). Isolated CSEN semester-7 advising students, one per bachelor-
// project case the Req 60 Postman collection and manual checklist use. Each passes
// every CSEN semester 1-6 course and every English course, except for its `failed`
// and `missing` codes, and has an empty draft schedule for the current term unless
// `schedule` says otherwise. None starts with a bachelor project or an extra-hours
// request. Password: Password123. Left out of the evaluation DB.
//
// Courses they can pick: core CSEN 701-704, CSEN 901, 903, 1001-1003; humanities
// HUMA 1001 (Project Management), SEM 1001 (Seminar), plus any failed German or
// Introduction to Management course (a repeat, priced EGP 1,000/h).
const { AcademicRecord, Course, Notification, StudentSchedule, Term, User } = models
const { FAILED, PASSED } = COURSE_RECORD_STATUS
const SEED_PASSWORD = 'Password123'

export const REQ60_FIXTURES = Object.freeze([
  { label: 'eligible', studentId: '60-60001', name: 'bachelor eligible' },
  { label: 'one.failed', studentId: '60-60002', name: 'eligible, 1 failed', failed: ['DE 404'] },
  {
    label: 'two.failed',
    studentId: '60-60003',
    name: 'eligible, 2 failed',
    failed: ['DE 404', 'MNGT 601'],
  },
  {
    label: 'three.failed',
    studentId: '60-60004',
    name: 'not eligible, 3 failed',
    failed: ['CSEN 102', 'DE 404', 'MNGT 601'],
    advisingReasons: [ADVISING_REASONS.MORE_THAN_TWO_FAILED],
  },
  {
    label: 'no.rpw',
    studentId: '60-60005',
    name: 'not eligible, RPW missing',
    missing: ['RPW 401'],
  },
  {
    label: 'english.missing',
    studentId: '60-60006',
    name: 'not eligible, English failed',
    failed: ['SM 101'],
  },
  {
    label: 'probation',
    studentId: '60-60007',
    name: 'eligible on probation',
    gpa: 3.8,
    advisingReasons: [ADVISING_REASONS.PROBATION],
  },
  {
    label: 'processed',
    studentId: '60-60008',
    name: 'eligible, schedule processed',
    schedule: SCHEDULE_STATUS.PROCESSED,
  },
  { label: 'no.draft', studentId: '60-60009', name: 'eligible, no draft', schedule: null },
])

export const req60Email = (label) => `req60.${label}@student.guc.edu.eg`

// Removes the fixture students and everything that points at them: projects and
// extra-hours requests added from Postman or the UI, and any payments, wallets,
// activity or notifications that followed. Returns how many students were removed.
export async function resetBachelorProjectFixtures() {
  const existing = await User.find({
    $or: [
      { email: { $in: REQ60_FIXTURES.map((fixture) => req60Email(fixture.label)) } },
      { studentId: { $in: REQ60_FIXTURES.map((fixture) => fixture.studentId) } },
    ],
  })
    .select('_id')
    .lean()
  const ids = existing.map((user) => user._id)
  if (!ids.length) return 0
  const owned = Object.values(models).filter((model) => model.schema?.path('student'))
  await Promise.all(owned.map((model) => model.deleteMany({ student: { $in: ids } })))
  await Notification.deleteMany({ user: { $in: ids } })
  await User.deleteMany({ _id: { $in: ids } })
  return ids.length
}

// Every run starts the fixtures fresh: no bachelor project and no extra-hours request.
export default async function seedBachelorProjectFixtures() {
  const term = await Term.findCurrent()
  if (!term) throw new Error('Req 60 fixtures require an academic term')
  const catalogue = await Course.find().select('code curriculum').lean()
  const required = catalogue.filter(
    (course) =>
      ENGLISH_COURSE_CODES.includes(course.code) ||
      course.curriculum.some(
        (placement) =>
          placement.major === MAJORS.CSEN && placement.semester != null && placement.semester <= 6,
      ),
  )
  if (!required.some((course) => course.code === 'RPW 401')) {
    throw new Error('Req 60 fixtures require the seeded catalogue')
  }
  const advisor = await User.findOne({
    role: ROLES.ADVISOR,
    accountStatus: ACCOUNT_STATUS.ACTIVE,
    inAdvisingSystem: true,
  }).sort({ _id: 1 })
  const passwordHash = await bcrypt.hash(SEED_PASSWORD, 10)
  await resetBachelorProjectFixtures()

  const created = []
  for (const fixture of REQ60_FIXTURES) {
    const email = req60Email(fixture.label)
    const student = await User.create({
      fullName: `Req 60 ${fixture.name}`,
      email,
      passwordHash,
      role: ROLES.ADVISING_STUDENT,
      studentId: fixture.studentId,
      major: MAJORS.CSEN,
      currentSemester: 7,
      gpa: fixture.gpa ?? 2.0,
      academicStanding: fixture.gpa >= 3.7 ? ACADEMIC_STANDING.PROBATION : ACADEMIC_STANDING.GOOD,
      completedHours: 170,
      advisingReasons: fixture.advisingReasons ?? [ADVISING_REASONS.TRANSFER],
      assignedAdvisor: advisor?._id,
      advisorHistory: advisor ? [{ advisor: advisor._id }] : [],
    })
    await AcademicRecord.create(
      required
        .filter((course) => !fixture.missing?.includes(course.code))
        .map((course) => {
          const failed = fixture.failed?.includes(course.code)
          return {
            student: student._id,
            course: course._id,
            academicYear: '2025/2026',
            season: RECORD_SEASONS.WINTER,
            status: failed ? FAILED : PASSED,
            grade: failed ? 5.0 : 2.0,
          }
        }),
    )
    if (fixture.schedule !== null) {
      const processed = fixture.schedule === SCHEDULE_STATUS.PROCESSED
      await StudentSchedule.create({
        student: student._id,
        term: term._id,
        entries: [],
        status: fixture.schedule ?? SCHEDULE_STATUS.DRAFT,
        createdBy: advisor?._id,
        ...(processed && { processedAt: new Date('2026-09-24'), processedBy: advisor?._id }),
      })
    }
    created.push(fixture.studentId)
  }
  return created
}
