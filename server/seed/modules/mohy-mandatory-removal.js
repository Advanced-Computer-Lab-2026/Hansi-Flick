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
// Req 69 (Mohy)
import { SCHEDULE_STATUS } from '../../constants/index.js'
import { CourseOffering, StudentSchedule } from '../../models/index.js'
// End Req 69 (Mohy)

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
  // Req 65 (Mohy)
  await seedReq65Fixtures({ term, courses, passwordHash })
  // End Req 65 (Mohy)
  // Req 69 (Mohy)
  await seedReq69Fixtures({ term, courses, passwordHash, advisor })
  // End Req 69 (Mohy)
  return true
}

// Req 65 (Mohy)
// One student of another Advisor (Omar) with decided requests at fixed dates, so the
// Coordinator's list shows every status, two Advisors and a known order. Reqs 66-67
// filter on these too. Saved with timestamps off so createdAt keeps the fixed date.
export const REQ65_OTHER_ADVISOR_EMAIL = 'omar.khaled@guc.edu.eg'
export const REQ65_COORDINATOR_EMAIL = 'tarek.nabil@guc.edu.eg'
export const REQ65_STUDENT = Object.freeze({
  label: 'listing',
  studentId: '65-65001',
  records: ['CSEN 701', 'CSEN 703'],
  requests: [
    ['CSEN 701', REQUEST_DECISION.APPROVED, '2026-10-10T09:00:00Z'],
    ['CSEN 703', REQUEST_DECISION.REJECTED, '2026-10-12T09:00:00Z'],
  ],
})

async function seedReq65Fixtures({ term, courses, passwordHash }) {
  const advisor = await User.findOne({ email: REQ65_OTHER_ADVISOR_EMAIL, role: ROLES.ADVISOR })
  const coordinator = await User.findOne({
    email: REQ65_COORDINATOR_EMAIL,
    role: ROLES.COORDINATOR,
  })
  if (!advisor || !coordinator) throw new Error('Req 65 seed requires Omar Khaled and Tarek Nabil')
  const spec = REQ65_STUDENT
  const email = `req65.${spec.label}@student.guc.edu.eg`
  let student = await User.findOne({ email })
  if (!student) {
    student = await User.create({
      fullName: 'Req 65 Listing',
      email,
      passwordHash,
      role: ROLES.ADVISING_STUDENT,
      studentId: spec.studentId,
      accountStatus: ACCOUNT_STATUS.ACTIVE,
      major: MAJORS.CSEN,
      currentSemester: 7,
      gpa: 2.4,
      academicStanding: ACADEMIC_STANDING.GOOD,
      advisingReasons: [ADVISING_REASONS.MORE_THAN_TWO_FAILED],
      assignedAdvisor: advisor._id,
    })
  }
  if (student.studentId !== spec.studentId) {
    throw new Error(`Req 65 fixture email is already used by another account: ${email}`)
  }
  if (!(await AcademicRecord.exists({ student: student._id }))) {
    for (const code of spec.records) {
      await AcademicRecord.create({
        student: student._id,
        course: courses[code]._id,
        academicYear: YEAR,
        season: SPRING,
        status: FAILED,
        grade: 5.0,
      })
    }
  }
  for (const [code, status, at] of spec.requests) {
    const filter = { student: student._id, course: courses[code]._id, term: term._id }
    if (await MandatoryRemovalRequest.exists(filter)) continue
    const createdAt = new Date(at)
    const decidedAt = new Date(createdAt.getTime() + 24 * 60 * 60 * 1000)
    const request = new MandatoryRemovalRequest({
      ...filter,
      requestedBy: advisor._id,
      reason: MANDATORY_REMOVAL_REASONS.MAKEUP_ELIGIBILITY,
      explanation: `Req 65 fixture: ${status} removal of ${code}.`,
      createdAt,
      updatedAt: decidedAt,
    })
    request.changeStatus(REQUEST_DECISION.PENDING, advisor, request.explanation)
    request.history[0].at = createdAt
    request.changeStatus(status, coordinator, `Req 65 fixture: ${status}.`)
    request.history[1].at = decidedAt
    request.decidedBy = coordinator._id
    request.decidedAt = decidedAt
    request.responseNote = `Req 65 fixture: ${status}.`
    await request.save({ timestamps: false })
  }
}
// End Req 65 (Mohy)

// Req 69 (Mohy)
// Rania's student with an unprocessed (draft) schedule holding CSEN 701 and CSEN 702 as
// mandatory entries, and a pending removal request for each: Postman approves CSEN 701
// (it leaves the draft) and rejects CSEN 702 (it stays).
export const REQ69_STUDENT = Object.freeze({
  label: 'decision',
  studentId: '69-69001',
  courses: ['CSEN 701', 'CSEN 702'],
})

async function seedReq69Fixtures({ term, courses, passwordHash, advisor }) {
  const spec = REQ69_STUDENT
  const email = `req69.${spec.label}@student.guc.edu.eg`
  let student = await User.findOne({ email })
  if (!student) {
    student = await User.create({
      fullName: 'Req 69 Decision',
      email,
      passwordHash,
      role: ROLES.ADVISING_STUDENT,
      studentId: spec.studentId,
      accountStatus: ACCOUNT_STATUS.ACTIVE,
      major: MAJORS.CSEN,
      currentSemester: 7,
      gpa: 2.4,
      academicStanding: ACADEMIC_STANDING.GOOD,
      advisingReasons: [ADVISING_REASONS.MORE_THAN_TWO_FAILED],
      assignedAdvisor: advisor._id,
    })
  }
  if (student.studentId !== spec.studentId) {
    throw new Error(`Req 69 fixture email is already used by another account: ${email}`)
  }
  if (!(await AcademicRecord.exists({ student: student._id }))) {
    for (const code of spec.courses) {
      await AcademicRecord.create({
        student: student._id,
        course: courses[code]._id,
        academicYear: YEAR,
        season: SPRING,
        status: FAILED,
        grade: 5.0,
      })
    }
  }
  if (!(await StudentSchedule.exists({ student: student._id, term: term._id }))) {
    const entries = []
    for (const code of spec.courses) {
      const offering = await CourseOffering.findOne({ course: courses[code]._id, term: term._id })
      if (!offering) throw new Error(`Req 69 seed requires a current-term offering of ${code}`)
      entries.push({
        course: courses[code]._id,
        offering: offering._id,
        slots: [],
        isMandatory: true,
      })
    }
    await StudentSchedule.create({
      student: student._id,
      term: term._id,
      status: SCHEDULE_STATUS.DRAFT,
      entries,
      createdBy: advisor._id,
    })
  }
  for (const code of spec.courses) {
    const filter = { student: student._id, course: courses[code]._id, term: term._id }
    if (await MandatoryRemovalRequest.exists(filter)) continue
    const request = new MandatoryRemovalRequest({
      ...filter,
      requestedBy: advisor._id,
      reason: MANDATORY_REMOVAL_REASONS.MAKEUP_ELIGIBILITY,
      explanation: `Req 69 fixture: pending removal of ${code}.`,
    })
    request.changeStatus(REQUEST_DECISION.PENDING, advisor, request.explanation)
    await request.save()
  }
}
// End Req 69 (Mohy)
