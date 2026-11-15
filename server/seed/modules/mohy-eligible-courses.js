import bcrypt from 'bcryptjs'
import {
  ACADEMIC_STANDING,
  COURSE_TYPES,
  ACCOUNT_STATUS,
  ADVISING_REASONS,
  COURSE_RECORD_STATUS,
  EXTRA_HOURS_DECISION,
  MAJORS,
  MANDATORY_REMOVAL_REASONS,
  PUBLICATION_STATUS,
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

// Owner: Mohy (req 70). Fixtures for viewing the other courses an advising student is
// eligible for, searchable by "Req 70 fixture". Full seed only (not --eval), like
// reqs 62 and 63. Additive: each document is created only when missing.
// Postman (mohy-requirement-70) relies on these students and reasons.
//
// Uses base.js's current (winter) term and its offerings; the only offering added is
// the fixture elective CSEN 1090's (see REQ70_FIXTURE_ELECTIVE).
// Published winter offerings include CSEN 701 (5h), 702 (5h, needs CSEN 601), 703 (4h),
// 704 (4h), DMET 502 (6h, CSEN semester 7), DMET 702/703/704/706 (DMET only),
// CSEN 901/903 and DMET 901 (semester 9), electives CSEN 911/913/914 and DMET 913.
// CSEN 501 and 503 have unpublished (draft) offerings; CSEN 602 runs in spring only.
//
// Each student passed every CSEN course below their semester, except what `records`
// overrides (a code listed there replaces the generated pass) or `notTaken` omits.

export const REQ70_ADVISOR_EMAIL = 'rania.fathy@guc.edu.eg'
export const REQ70_OTHER_ADVISOR_EMAIL = 'omar.khaled@guc.edu.eg'
export const REQ70_COORDINATOR_EMAIL = 'tarek.nabil@guc.edu.eg'

const RANIA = 'rania'
const OMAR = 'omar'
const { CURRENT, FAILED, PASSED } = COURSE_RECORD_STATUS
const THIS_TERM = ['2026/2027', RECORD_SEASONS.WINTER]

// Semester and GPA decide the allowance (req 59): semester 7 → 28, semester 8 → 24,
// semester 5 → 30, semesters 1-2 → none.
export const REQ70_STUDENTS = Object.freeze([
  { label: 'normal', studentId: '70-70001', advisor: RANIA, semester: 7, schedule: 'draft' },
  {
    label: 'completed',
    studentId: '70-70002',
    advisor: RANIA,
    semester: 7,
    // Taken early in the summer: COMPLETED.
    records: [['CSEN 701', PASSED, '2025/2026', RECORD_SEASONS.SUMMER]],
    schedule: 'draft',
  },
  {
    label: 'prereq-unmet',
    studentId: '70-70003',
    advisor: RANIA,
    semester: 7,
    // CSEN 702 needs CSEN 601: failed, so PREREQ_UNMET.
    records: [['CSEN 601', FAILED]],
    schedule: 'draft',
  },
  {
    label: 'prereq-met',
    studentId: '70-70004',
    advisor: RANIA,
    semester: 7,
    // CSEN 601 failed then passed in the makeup: resolved, so CSEN 702 is eligible.
    records: [
      ['CSEN 601', FAILED],
      ['CSEN 601', PASSED, '2025/2026', RECORD_SEASONS.FIRST_MAKEUP],
    ],
    schedule: 'draft',
  },
  {
    label: 'prereq-in-progress',
    studentId: '70-70005',
    advisor: RANIA,
    semester: 7,
    // D1: CSEN 601 in progress doesn't count, so CSEN 702 is PREREQ_UNMET.
    records: [['CSEN 601', CURRENT, ...THIS_TERM]],
    schedule: 'draft',
  },
  {
    label: 'season-and-draft-offering',
    studentId: '70-70006',
    advisor: RANIA,
    semester: 7,
    // Never took CSEN 602 (spring only → NOT_OFFERED_SEASON) or CSEN 501 (draft
    // offering → NOT_PUBLISHED).
    notTaken: ['CSEN 602', 'CSEN 501'],
    schedule: 'draft',
  },
  {
    label: 'mandatory-and-removals',
    studentId: '70-70007',
    advisor: RANIA,
    semester: 7,
    // Semester 7 courses taken early and failed: CSEN 703 MANDATORY; CSEN 704 with an
    // approved removal → REMOVAL_APPROVED (D5); CSEN 701 with a pending removal is
    // still MANDATORY.
    records: [
      ['CSEN 701', FAILED],
      ['CSEN 703', FAILED],
      ['CSEN 704', FAILED],
    ],
    removals: [
      ['CSEN 704', REQUEST_DECISION.APPROVED],
      ['CSEN 701', REQUEST_DECISION.PENDING],
    ],
    schedule: 'draft',
  },
  {
    label: 'extra-hours',
    studentId: '70-70008',
    advisor: RANIA,
    semester: 7,
    // D4: CSEN 704 is in a pending extra-hours request → IN_EXTRA_HOURS.
    extraHours: [{ code: 'CSEN 704', decision: EXTRA_HOURS_DECISION.PENDING }],
    schedule: 'draft',
  },
  {
    label: 'in-draft',
    studentId: '70-70009',
    advisor: RANIA,
    semester: 7,
    // CSEN 704 is already in the draft as a non-mandatory course: inDraft true.
    otherEntries: ['CSEN 704'],
    schedule: 'draft',
  },
  {
    label: 'allowance-full',
    studentId: '70-70010',
    advisor: RANIA,
    semester: 7,
    // 28 hours of failed courses (CSEN 903 taken early), all selected as mandatory:
    // remaining 0, so every eligible course (the odd-semester electives) has
    // fitsRemaining false (D6).
    records: [
      ['CSEN 701', FAILED],
      ['CSEN 702', FAILED],
      ['CSEN 703', FAILED],
      ['CSEN 704', FAILED],
      ['DMET 502', FAILED],
      ['CSEN 903', FAILED],
    ],
    mandatoryEntries: ['CSEN 701', 'CSEN 702', 'CSEN 703', 'CSEN 704', 'DMET 502', 'CSEN 903'],
    schedule: 'draft',
  },
  {
    label: 'semester-2',
    studentId: '70-70011',
    advisor: RANIA,
    semester: 2,
    schedule: 'draft',
  },
  {
    label: 'undeclared',
    studentId: '70-70012',
    advisor: RANIA,
    semester: 2,
    major: MAJORS.UNDECLARED,
    schedule: 'draft',
  },
  { label: 'other-advisor', studentId: '70-70013', advisor: OMAR, semester: 7, schedule: 'draft' },
  { label: 'no-draft', studentId: '70-70014', advisor: RANIA, semester: 7 },
  {
    label: 'semester-ahead',
    studentId: '70-70015',
    advisor: RANIA,
    semester: 5,
    // Semester 7 courses are ahead of semester 5 → SEMESTER_AHEAD.
    schedule: 'draft',
  },
  // Electives (Confirmed by Mohy, pending TA): origin 9 → odd semesters only, origin 10
  // → even semesters only, no origin → any semester. This module gives CSEN 911 origin 9
  // and adds the fixture elective CSEN 1090 with origin 10 (see REQ70_ELECTIVES).
  {
    // Origin 9 in an odd semester → eligible.
    label: 'elective-odd',
    studentId: '70-70016',
    advisor: RANIA,
    semester: 7,
    schedule: 'draft',
  },
  {
    // Origin 9 in an even semester → ELECTIVE_PARITY.
    label: 'elective-parity',
    studentId: '70-70017',
    advisor: RANIA,
    semester: 8,
    schedule: 'draft',
  },
  {
    // Semester 10: CSEN 911 (origin 9) blocked, DMET 913 (no origin) eligible.
    label: 'elective-semester-10',
    studentId: '70-70018',
    advisor: RANIA,
    semester: 10,
    schedule: 'draft',
  },
  {
    // Semester 10: CSEN 1090 (origin 10) eligible.
    label: 'elective-origin-10',
    studentId: '70-70019',
    advisor: RANIA,
    semester: 10,
    schedule: 'draft',
  },
])

// Origins for the elective fixtures: CSEN 911 (a seeded elective) gets origin 9 for both
// majors; CSEN 1090 is a fixture-only elective (curriculum semester 10 → origin 10) with its own
// published offering this term. Both are full seed only.
export const REQ70_ELECTIVE_ORIGINS = Object.freeze({ 'CSEN 911': 9 })
export const REQ70_FIXTURE_ELECTIVE = Object.freeze({
  code: 'CSEN 1090',
  name: 'Req 70 fixture elective (origin 10)',
  creditHours: 4,
  lectureHours: 2,
  tutorialHours: 2,
  labHours: 0,
  courseType: COURSE_TYPES.ELECTIVE,
  curriculum: [
    { major: MAJORS.CSEN, semester: 10 },
    { major: MAJORS.DMET, semester: 10 },
  ],
  offeringSeasons: [SEASONS.WINTER, SEASONS.SPRING],
  prerequisites: [],
})

// Load, change, save(): the course's curriculum semester becomes the origin.
async function setElectiveOrigins() {
  for (const [code, origin] of Object.entries(REQ70_ELECTIVE_ORIGINS)) {
    const course = await Course.findOne({ code })
    if (!course) throw new Error(`Req 70 seed requires the course ${code}`)
    if (course.curriculum.every((placement) => placement.semester === origin)) continue
    for (const placement of course.curriculum) placement.semester = origin
    await course.save()
  }
}

async function ensureFixtureElective(term) {
  let course = await Course.findOne({ code: REQ70_FIXTURE_ELECTIVE.code })
  if (!course) course = await Course.create({ ...REQ70_FIXTURE_ELECTIVE })
  if (!(await CourseOffering.exists({ course: course._id, term: term._id }))) {
    await CourseOffering.create({
      course: course._id,
      term: term._id,
      instructors: ['Req 70 fixture'],
      publicationStatus: PUBLICATION_STATUS.PUBLISHED,
      publishedAt: term.termStart,
    })
  }
}

const titleCase = (label) =>
  label
    .split('-')
    .map((word, index) => (index === 0 ? word[0].toUpperCase() + word.slice(1) : word))
    .join(' ')
export const req70Email = (label) => `req70.${label}@student.guc.edu.eg`
export const req70Name = (label) => `Req 70 ${titleCase(label)}`

export function studentDoc(spec, { passwordHash, advisors }) {
  return {
    fullName: req70Name(spec.label),
    email: req70Email(spec.label),
    passwordHash,
    role: ROLES.ADVISING_STUDENT,
    studentId: spec.studentId,
    accountStatus: ACCOUNT_STATUS.ACTIVE,
    major: spec.major ?? MAJORS.CSEN,
    currentSemester: spec.semester,
    gpa: 2.4,
    academicStanding: ACADEMIC_STANDING.GOOD,
    advisingReasons: [ADVISING_REASONS.MORE_THAN_TWO_FAILED],
    assignedAdvisor: advisors[spec.advisor]._id,
  }
}

// The academic year and season `back` terms before the current winter 2026/2027 term.
export function termBefore(back) {
  const start = 2026 - Math.ceil(back / 2)
  return {
    academicYear: `${start}/${start + 1}`,
    season: back % 2 ? RECORD_SEASONS.SPRING : RECORD_SEASONS.WINTER,
  }
}

const gradeFor = (status) => (status === FAILED ? 5.0 : status === PASSED ? 2.3 : null)

// Passed records for every non-elective course in the CSEN plan (or the student's
// major) below the student's semester, then the spec's own records. `courses` is the catalogue keyed by code.
export function recordDocs(spec, { student, courses }) {
  const major = spec.major ?? MAJORS.CSEN
  const overridden = new Set([
    ...(spec.records ?? []).map(([code]) => code),
    ...(spec.notTaken ?? []),
  ])
  const generated = Object.values(courses)
    .map((course) => ({
      course,
      semester: course.curriculum.find((placement) => placement.major === major)?.semester,
    }))
    // Electives are chosen, not part of the fixed history (as in base.js).
    .filter(
      ({ course, semester }) =>
        semester &&
        semester < spec.semester &&
        course.courseType !== COURSE_TYPES.ELECTIVE &&
        !overridden.has(course.code),
    )
    .sort((a, b) => a.semester - b.semester || a.course.code.localeCompare(b.course.code))
    .map(({ course, semester }) => ({
      student: student._id,
      course: course._id,
      ...termBefore(spec.semester - semester),
      status: PASSED,
      grade: gradeFor(PASSED),
    }))
  const own = (spec.records ?? []).map(([code, status, academicYear, season]) => {
    if (!courses[code]) throw new Error(`Req 70 seed requires the course ${code}`)
    return {
      student: student._id,
      course: courses[code]._id,
      academicYear: academicYear ?? '2025/2026',
      season: season ?? RECORD_SEASONS.SPRING,
      status,
      grade: gradeFor(status),
    }
  })
  return [...generated, ...own]
}

async function findStaff(email, role) {
  const user = await User.findOne({ email, role })
  if (!user) throw new Error(`Req 70 seed requires the ${role} ${email}`)
  return user
}

const entryFor = (code, { courses, offerings }, isMandatory) => {
  if (!offerings[code]) throw new Error(`Req 70 seed requires an offering of ${code}`)
  return {
    course: courses[code]._id,
    offering: offerings[code]._id,
    slots: [],
    isMandatory,
  }
}

export default async function seedEligibleCourseFixtures() {
  const term = await Term.findCurrent()
  if (!term) throw new Error('Req 70 seed requires an academic term')
  const advisors = {
    [RANIA]: await findStaff(REQ70_ADVISOR_EMAIL, ROLES.ADVISOR),
    [OMAR]: await findStaff(REQ70_OTHER_ADVISOR_EMAIL, ROLES.ADVISOR),
  }
  const coordinator = await findStaff(REQ70_COORDINATOR_EMAIL, ROLES.COORDINATOR)
  await setElectiveOrigins()
  await ensureFixtureElective(term)
  const list = await Course.find().select('code creditHours courseType curriculum')
  const courses = Object.fromEntries(list.map((course) => [course.code, course]))
  const offerings = Object.fromEntries(
    (await CourseOffering.find({ term: term._id }).select('course')).map((offering) => [
      list.find((course) => course._id.equals(offering.course))?.code,
      offering,
    ]),
  )
  const catalogue = { courses, offerings }
  const passwordHash = await bcrypt.hash('Password123', 10)

  for (const spec of REQ70_STUDENTS) {
    const email = req70Email(spec.label)
    let student = await User.findOne({ email })
    if (!student) student = await User.create(studentDoc(spec, { passwordHash, advisors }))
    if (student.studentId !== spec.studentId) {
      throw new Error(`Req 70 fixture email is already used by another account: ${email}`)
    }

    if (!(await AcademicRecord.exists({ student: student._id }))) {
      await AcademicRecord.create(recordDocs(spec, { student, courses }))
    }

    for (const [code, status] of spec.removals ?? []) {
      const filter = { student: student._id, course: courses[code]._id, term: term._id }
      if (await MandatoryRemovalRequest.exists(filter)) continue
      const request = new MandatoryRemovalRequest({
        ...filter,
        requestedBy: advisors[RANIA]._id,
        reason: MANDATORY_REMOVAL_REASONS.MAKEUP_ELIGIBILITY,
        explanation: `Req 70 fixture: ${status} removal of ${code}.`,
      })
      if (status !== REQUEST_DECISION.PENDING) {
        request.changeStatus(status, coordinator, `Req 70 fixture: ${status}.`)
        request.decidedBy = coordinator._id
        request.decidedAt = new Date('2026-10-20T10:00:00Z')
      }
      await request.save()
    }

    for (const item of spec.extraHours ?? []) {
      const filter = {
        student: student._id,
        term: term._id,
        'items.course': courses[item.code]._id,
      }
      if (await ExtraHoursRequest.exists(filter)) continue
      const request = new ExtraHoursRequest({
        reference: await nextReference(REFERENCE_PREFIXES.EXTRA_HOURS_REQUEST),
        student: student._id,
        term: term._id,
        requestedBy: advisors[spec.advisor]._id,
        items: [{ course: courses[item.code]._id, creditHours: courses[item.code].creditHours }],
      })
      await request.save()
    }

    if (
      spec.schedule &&
      !(await StudentSchedule.exists({ student: student._id, term: term._id }))
    ) {
      await StudentSchedule.create({
        student: student._id,
        term: term._id,
        status: SCHEDULE_STATUS.DRAFT,
        createdBy: advisors[spec.advisor]._id,
        entries: [
          ...(spec.mandatoryEntries ?? []).map((code) => entryFor(code, catalogue, true)),
          ...(spec.otherEntries ?? []).map((code) => entryFor(code, catalogue, false)),
        ],
      })
    }
  }
  return true
}
