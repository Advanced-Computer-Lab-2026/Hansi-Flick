import bcrypt from 'bcryptjs'
import {
  ACADEMIC_STANDING,
  ACCOUNT_STATUS,
  ADVISING_REASONS,
  COURSE_RECORD_STATUS,
  COURSE_TYPES,
  EXTRA_HOURS_DECISION,
  MAJORS,
  MANDATORY_REMOVAL_REASONS,
  RECORD_SEASONS,
  REFERENCE_PREFIXES,
  REQUEST_DECISION,
  ROLES,
  SCHEDULE_STATUS,
  SEASONS,
} from '../../constants/index.js'
import {
  AcademicRecord,
  Course,
  CourseOffering,
  ExtraHoursRequest,
  MandatoryRemovalRequest,
  StudentSchedule,
  Term,
  User,
} from '../../models/index.js'
import { nextReference } from '../../utils/next-reference.js'

// Owner: Mohy (req 63). Fixtures for selecting mandatory courses, searchable by
// "Req 63". Full seed only (not --eval), like reqs 55, 60 and 62. Additive: each
// document is created only when missing, so a re-run never overwrites later edits.
// Postman (mohy-requirement-63) relies on these IDs and hours.
//
// Current-term offerings from base.js: published CSEN 701 (5h), CSEN 702 (5h),
// CSEN 703 (4h), DMET 502 (6h), CSEN 901, CSEN 903, DMET 901 (4h each); unpublished
// CSEN 501; layal.js adds an unpublished MATH 103. PHYS 1063 is a fixture-only elective
// (no fixed semester) created here with no offering, so "no offering this term" stays true whatever
// other modules offer (graduation-plans.js, which runs before this module, creates an
// offering for the first introductory course without one, e.g. PHYS 101). Catalogue
// seasons: odd semesters winter, even spring, so CSEN 602 (semester 6) is not offered
// in the winter term.

export const REQ63_ADVISOR_EMAIL = 'rania.fathy@guc.edu.eg'
export const REQ63_OTHER_ADVISOR_EMAIL = 'omar.khaled@guc.edu.eg'
export const REQ63_COORDINATOR_EMAIL = 'tarek.nabil@guc.edu.eg'

// Fixture-only course that never gets an offering (C3 "No offering this term").
export const REQ63_NO_OFFERING_COURSE = Object.freeze({
  code: 'PHYS 1063',
  name: 'Req 63 fixture course (no offering)',
  creditHours: 5,
  lectureHours: 3,
  tutorialHours: 2,
  labHours: 0,
  // An elective with no fixed semester, so no student "owes" it: graduation plans
  // and bachelor-project eligibility only count core courses in semesters 1-6.
  courseType: COURSE_TYPES.ELECTIVE,
  curriculum: [
    { major: MAJORS.CSEN, semester: null },
    { major: MAJORS.DMET, semester: null },
  ],
  offeringSeasons: [SEASONS.WINTER, SEASONS.SPRING],
  prerequisites: [],
})
const NO_OFFERING = REQ63_NO_OFFERING_COURSE.code

const RANIA = 'rania'
const OMAR = 'omar'
const { FAILED, PASSED, UNATTENDED } = COURSE_RECORD_STATUS

export const REQ63_COURSE_CODES = Object.freeze([
  'CSEN 701',
  'CSEN 702',
  'CSEN 703',
  'DMET 502',
  'CSEN 901',
  'CSEN 903',
  'DMET 901',
  'CSEN 501',
  'MATH 103',
  'CSEN 602',
  NO_OFFERING,
])

const failed = (...codes) => codes.map((code) => [code, FAILED])
const ALL_SEVEN = [
  'CSEN 701',
  'CSEN 702',
  'CSEN 703',
  'DMET 502',
  'CSEN 901',
  'CSEN 903',
  'DMET 901',
]

// One entry per case. Semester and GPA decide the allowance (req 59):
// semester 7 → 28, semester 8 → 24, semester 3 with GPA 3.8 (probation) → 26,
// semester 2 → none. `schedule` is the current-term schedule to seed, if any.
export const REQ63_STUDENTS = Object.freeze([
  {
    label: 'fits',
    studentId: '63-63001',
    advisor: RANIA,
    semester: 7,
    // CSEN 702 failed then passed: not a candidate.
    records: [
      ['CSEN 701', FAILED],
      ['CSEN 703', UNATTENDED],
      ['CSEN 702', FAILED],
      ['CSEN 702', PASSED, '2025/2026', RECORD_SEASONS.FIRST_MAKEUP],
    ],
    schedule: 'draft',
  },
  {
    label: 'exceeds',
    studentId: '63-63002',
    advisor: RANIA,
    semester: 8,
    records: failed('CSEN 701', 'CSEN 702', 'CSEN 703', 'DMET 502', 'CSEN 901', 'CSEN 903'),
    schedule: 'draft',
  },
  {
    label: 'probation',
    studentId: '63-63003',
    advisor: RANIA,
    semester: 3,
    gpa: 3.8,
    records: failed(...ALL_SEVEN),
    schedule: 'draft',
  },
  {
    label: 'not-offered',
    studentId: '63-63004',
    advisor: RANIA,
    semester: 7,
    // C3 reasons: CSEN 602 not offered in Winter (spring only), PHYS 1063 no offering
    // this term (a fixture-only winter course), CSEN 501 not published yet.
    // CSEN 701 is offered.
    records: failed(NO_OFFERING, 'CSEN 501', 'CSEN 701', 'CSEN 602'),
    schedule: 'draft',
  },
  {
    label: 'removal',
    studentId: '63-63005',
    advisor: RANIA,
    semester: 7,
    records: failed('CSEN 701', 'CSEN 702', 'CSEN 703'),
    removals: [
      ['CSEN 701', REQUEST_DECISION.APPROVED],
      ['CSEN 702', REQUEST_DECISION.PENDING],
      ['CSEN 703', REQUEST_DECISION.REJECTED],
    ],
    schedule: 'draft',
  },
  {
    label: 'extra-hours',
    studentId: '63-63006',
    advisor: RANIA,
    semester: 8,
    records: failed('CSEN 701', 'CSEN 702', 'CSEN 703'),
    // CSEN 701 is a bachelor-project course in a pending request; CSEN 703 is in an
    // approved request and already in the draft as an extra-hours entry.
    extraHours: [
      { code: 'CSEN 701', decision: EXTRA_HOURS_DECISION.PENDING, withBachelorProject: true },
      { code: 'CSEN 703', decision: EXTRA_HOURS_DECISION.APPROVED, inDraft: true },
    ],
    // A normal non-mandatory course that every save must keep.
    otherEntries: ['CSEN 901'],
    schedule: 'draft',
  },
  {
    label: 'no-draft',
    studentId: '63-63007',
    advisor: RANIA,
    semester: 7,
    records: failed('CSEN 701'),
  },
  {
    label: 'ready-for-review',
    studentId: '63-63008',
    advisor: RANIA,
    semester: 7,
    records: failed('CSEN 701'),
    schedule: 'review',
  },
  {
    label: 'semester-2',
    studentId: '63-63009',
    advisor: RANIA,
    semester: 2,
    records: failed('MATH 103'),
    schedule: 'draft',
  },
  {
    label: 'other-advisor',
    studentId: '63-63010',
    advisor: OMAR,
    semester: 7,
    records: failed('CSEN 701'),
    schedule: 'draft',
  },
  {
    label: 'reopened',
    studentId: '63-63011',
    advisor: RANIA,
    semester: 7,
    records: failed('CSEN 701', 'CSEN 703'),
    schedule: 'reopened',
  },
  {
    // Semester 8 (24h) with 14h of other courses: CSEN 701 + 702 (10h) fits exactly,
    // adding CSEN 703 is 4 hours over (C13). DMET 502 is failed and already in the
    // draft as a non-mandatory course (C10).
    label: 'others-over',
    studentId: '63-63012',
    advisor: RANIA,
    semester: 8,
    records: failed('CSEN 701', 'CSEN 702', 'CSEN 703', 'DMET 502'),
    otherEntries: ['DMET 502', 'CSEN 901', 'CSEN 903'],
    schedule: 'draft',
  },
])

const titleCase = (label) =>
  label
    .split('-')
    .map((word, index) => (index === 0 ? word[0].toUpperCase() + word.slice(1) : word))
    .join(' ')
export const req63Email = (label) => `req63.${label}@student.guc.edu.eg`
export const req63Name = (label) => `Req 63 ${titleCase(label)}`

export function studentDoc(spec, { passwordHash, advisors }) {
  const probation = spec.gpa >= 3.7
  return {
    fullName: req63Name(spec.label),
    email: req63Email(spec.label),
    passwordHash,
    role: ROLES.ADVISING_STUDENT,
    studentId: spec.studentId,
    accountStatus: ACCOUNT_STATUS.ACTIVE,
    major: MAJORS.CSEN,
    currentSemester: spec.semester,
    gpa: spec.gpa ?? 2.4,
    academicStanding: probation ? ACADEMIC_STANDING.PROBATION : ACADEMIC_STANDING.GOOD,
    advisingReasons: probation
      ? [ADVISING_REASONS.PROBATION]
      : [ADVISING_REASONS.MORE_THAN_TWO_FAILED],
    ...(spec.advisor ? { assignedAdvisor: advisors[spec.advisor]._id } : {}),
  }
}

export function recordDocs(spec, { student, courses }) {
  return spec.records.map(([code, status, academicYear, season]) => ({
    student: student._id,
    course: courses[code]._id,
    academicYear: academicYear ?? '2025/2026',
    season: season ?? RECORD_SEASONS.SPRING,
    status,
    grade: status === FAILED ? 5.0 : status === PASSED ? 2.3 : null,
  }))
}

export function scheduleDoc(spec, { student, term, advisor, coordinator, entries }) {
  const base = {
    student: student._id,
    term: term._id,
    entries,
    createdBy: advisor._id,
  }
  const at = (day) => new Date(`2026-10-${String(day).padStart(2, '0')}T10:00:00Z`)
  switch (spec.schedule) {
    case 'draft':
      return { ...base, status: SCHEDULE_STATUS.DRAFT }
    case 'review':
      return {
        ...base,
        status: SCHEDULE_STATUS.READY_FOR_STUDENT_REVIEW,
        readyForReviewAt: at(5),
        readyForReviewBy: advisor._id,
      }
    case 'reopened':
      return {
        ...base,
        status: SCHEDULE_STATUS.DRAFT,
        version: 2,
        readyForReviewAt: at(5),
        readyForReviewBy: advisor._id,
        processedAt: at(8),
        processedBy: advisor._id,
        reopenedAt: at(12),
        reopenedBy: coordinator._id,
        reopenReason: 'Req 63 fixture: reopened to change the mandatory courses.',
      }
    default:
      throw new Error(`Unknown Req 63 schedule fixture: ${spec.schedule}`)
  }
}

async function findStaff(email, role) {
  const user = await User.findOne({ email, role })
  if (!user) throw new Error(`Req 63 seed requires the ${role} ${email}`)
  return user
}

async function ensureNoOfferingCourse() {
  if (!(await Course.exists({ code: NO_OFFERING }))) {
    await Course.create({ ...REQ63_NO_OFFERING_COURSE })
  }
}

async function loadCatalogue(term) {
  const list = await Course.find({ code: { $in: REQ63_COURSE_CODES } })
  const courses = Object.fromEntries(list.map((course) => [course.code, course]))
  const offerings = {}
  for (const code of REQ63_COURSE_CODES) {
    if (!courses[code]) throw new Error(`Req 63 seed requires the course ${code}`)
    offerings[code] = await CourseOffering.findOne({ course: courses[code]._id, term: term._id })
  }
  return { courses, offerings }
}

const entryFor = (code, { courses, offerings }, extra = {}) => {
  if (!offerings[code]) throw new Error(`Req 63 seed requires an offering of ${code}`)
  return {
    course: courses[code]._id,
    offering: offerings[code]._id,
    slots: [],
    isMandatory: false,
    ...extra,
  }
}

export default async function seedMandatoryCourseFixtures() {
  const term = await Term.findCurrent()
  if (!term) throw new Error('Req 63 seed requires an academic term')
  const advisors = {
    [RANIA]: await findStaff(REQ63_ADVISOR_EMAIL, ROLES.ADVISOR),
    [OMAR]: await findStaff(REQ63_OTHER_ADVISOR_EMAIL, ROLES.ADVISOR),
  }
  const coordinator = await findStaff(REQ63_COORDINATOR_EMAIL, ROLES.COORDINATOR)
  await ensureNoOfferingCourse()
  const catalogue = await loadCatalogue(term)
  const { courses } = catalogue
  const passwordHash = await bcrypt.hash('Password123', 10)

  for (const spec of REQ63_STUDENTS) {
    const email = req63Email(spec.label)
    let student = await User.findOne({ email })
    if (!student) student = await User.create(studentDoc(spec, { passwordHash, advisors }))
    if (student.studentId !== spec.studentId) {
      throw new Error(`Req 63 fixture email is already used by another account: ${email}`)
    }

    if (!(await AcademicRecord.exists({ student: student._id }))) {
      for (const doc of recordDocs(spec, { student, courses })) await AcademicRecord.create(doc)
    }

    for (const [code, status] of spec.removals ?? []) {
      const filter = { student: student._id, course: courses[code]._id, term: term._id }
      if (await MandatoryRemovalRequest.exists(filter)) continue
      const request = new MandatoryRemovalRequest({
        ...filter,
        requestedBy: advisors[RANIA]._id,
        reason: MANDATORY_REMOVAL_REASONS.MAKEUP_ELIGIBILITY,
        explanation: `Req 63 fixture: ${status} removal of ${code}.`,
      })
      if (status !== REQUEST_DECISION.PENDING) {
        request.changeStatus(status, coordinator, `Req 63 fixture: ${status}.`)
        request.decidedBy = coordinator._id
        request.decidedAt = new Date('2026-10-20T10:00:00Z')
      }
      await request.save()
    }

    const draftEntries = (spec.otherEntries ?? []).map((code) => entryFor(code, catalogue))
    for (const item of spec.extraHours ?? []) {
      const filter = {
        student: student._id,
        term: term._id,
        'items.course': courses[item.code]._id,
      }
      let request = await ExtraHoursRequest.findOne(filter)
      if (!request) {
        request = new ExtraHoursRequest({
          reference: await nextReference(REFERENCE_PREFIXES.EXTRA_HOURS_REQUEST),
          student: student._id,
          term: term._id,
          requestedBy: advisors[RANIA]._id,
          items: [{ course: courses[item.code]._id, creditHours: courses[item.code].creditHours }],
          withBachelorProject: Boolean(item.withBachelorProject),
        })
        if (item.decision !== EXTRA_HOURS_DECISION.PENDING) {
          request.changeStatus(item.decision, coordinator, 'Req 63 fixture.', 'decision')
          request.decidedBy = coordinator._id
          request.decidedAt = new Date('2026-10-20T10:00:00Z')
        }
        await request.save()
      }
      if (item.inDraft) {
        draftEntries.push(entryFor(item.code, catalogue, { extraHoursRequest: request._id }))
      }
    }

    if (
      spec.schedule &&
      !(await StudentSchedule.exists({ student: student._id, term: term._id }))
    ) {
      await StudentSchedule.create(
        scheduleDoc(spec, {
          student,
          term,
          advisor: advisors[spec.advisor ?? RANIA],
          coordinator,
          entries: draftEntries,
        }),
      )
    }
  }
  return true
}
