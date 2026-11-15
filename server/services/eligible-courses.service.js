import {
  COURSE_RECORD_STATUS,
  COURSE_TYPES,
  MAJORS,
  REQUEST_DECISION,
  ROLES,
  SEASON_LABELS,
} from '../constants/index.js'
import {
  AcademicRecord,
  Course,
  CourseOffering,
  ExtraHoursRequest,
  MandatoryRemovalRequest,
  StudentSchedule,
  User,
} from '../models/index.js'
import { getAllowance } from './advising-details.service.js'
import { findAdvisingStudent, resolveTerm } from './draft-schedule.service.js'
import {
  EXTRA_HOURS_EXCLUDED,
  MESSAGES as MANDATORY_MESSAGES,
  NOT_OFFERED,
  getRemainingAllowance,
  notOfferedReason,
} from './mandatory-courses.service.js'
import { getMandatoryCourseCandidates } from './student-workspace.service.js'

// Owner: Mohy (req 70). The other courses (not the mandatory ones, req 63) an advising
// student can take in the selected term. Read-only: nothing here writes. Layal's
// req 71 (add a course to the draft) calls getEligibleCourses() and enforces the
// allowance; this only flags courses that don't fit (fitsRemaining).

// ---- Assumptions (Mohy, pending TA): one constant each ----

// D1: a prerequisite counts only when passed. In-progress attempts and courses in the
// same term's draft don't count.
export const PREREQ_MUST_BE_PASSED = true
// D2: core and humanities courses: curriculum semester ≤ student semester + this.
export const SEMESTER_PROGRESSION_MAX_AHEAD = 0
// Electives (Confirmed by Mohy, pending TA): an elective has an origin semester of 9 or
// 10 (source: the curriculum sheet lists the Elective I/II slots in semesters 9 and 10).
// It can be taken in any semester (earlier, equal or later) whose parity matches the
// origin: origin 9 → odd semesters, origin 10 → even semesters. The origin is the
// elective's curriculum semester for the student's major when it is 9 or 10; null or
// any other value means it may be either, so every semester is allowed. A missing or
// invalid student semester also allows electives. The offering's eligibleGroups is not
// used here: it targets normal students' elective assignment (electives.service.js,
// templates.service.js), not advising.
export const ELECTIVE_ORIGIN_SEMESTERS = Object.freeze([9, 10])
export const ADVISING_ELECTIVES_EARLY = true
export const ELECTIVE_PARITY_MUST_MATCH = true
export const ELECTIVE_RULES = Object.freeze({
  early: ADVISING_ELECTIVES_EARLY,
  parity: ELECTIVE_PARITY_MUST_MATCH,
})
// D3: failed/unattended courses (not removed by an approved request) belong to req 63.
export const EXCLUDE_MANDATORY_CANDIDATES = true
// D4: a course in a pending or approved extra-hours request (bachelor-project courses
// included) is handled there, not here.
export const EXCLUDE_EXTRA_HOURS_COURSES = true
// D5: an approved removal (deferral) for this student + course + term means not this term.
export const APPROVED_REMOVAL_EXCLUDES = true
// D6: courses are listed even when the allowance is full; fitsRemaining only flags them.
export const SHOW_EVEN_IF_ALLOWANCE_FULL = true
// D7: the sheet names Advisor and Coordinator only; an Administrator gets 403.
export const ADMIN_FORBIDDEN = true
export const ELIGIBLE_COURSE_ROLES = Object.freeze(
  ADMIN_FORBIDDEN
    ? [ROLES.ADVISOR, ROLES.COORDINATOR]
    : [ROLES.ADVISOR, ROLES.COORDINATOR, ROLES.ADMINISTRATOR],
)
// D8: the curriculum has no common/first-year plan for an undeclared major (every
// placement is CSEN or DMET), so such a student gets no courses and this message.
export const UNDECLARED_MAJOR_MESSAGE = 'Major not declared'
// D9: the Course model has no corequisites field, so corequisites are not checked.
export const COREQUISITES_SUPPORTED = false

// Reason codes, in the order they are checked. `reasonCode` is the first that applies.
export const REASONS = Object.freeze({
  NOT_OFFERED_SEASON: 'NOT_OFFERED_SEASON',
  NO_OFFERING_THIS_TERM: 'NO_OFFERING_THIS_TERM',
  NOT_PUBLISHED: 'NOT_PUBLISHED',
  COMPLETED: 'COMPLETED',
  MANDATORY: 'MANDATORY',
  IN_PROGRESS: 'IN_PROGRESS',
  PREREQ_UNMET: 'PREREQ_UNMET',
  SEMESTER_AHEAD: 'SEMESTER_AHEAD',
  ELECTIVE_PARITY: 'ELECTIVE_PARITY',
  NOT_IN_PLAN: 'NOT_IN_PLAN',
  IN_EXTRA_HOURS: 'IN_EXTRA_HOURS',
  REMOVAL_APPROVED: 'REMOVAL_APPROVED',
})
export const REASON_ORDER = Object.freeze(Object.values(REASONS))

// Req 63's three "not offered" reasons (C3), with req 70's codes.
const OFFERING_REASON = Object.freeze({
  [NOT_OFFERED.SEASON]: REASONS.NOT_OFFERED_SEASON,
  [NOT_OFFERED.NO_OFFERING]: REASONS.NO_OFFERING_THIS_TERM,
  [NOT_OFFERED.UNPUBLISHED]: REASONS.NOT_PUBLISHED,
})

export const MESSAGES = Object.freeze({
  COMPLETED: 'Already completed',
  MANDATORY: 'Handled in Mandatory courses',
  IN_PROGRESS: 'Currently in progress',
  PREREQ_UNMET: (codes) => `Prerequisites not passed: ${codes.join(', ')}`,
  SEMESTER_AHEAD: (courseSemester, studentSemester) =>
    `Curriculum semester ${courseSemester} is after the student's semester ${studentSemester}`,
  ELECTIVE_PARITY: (origin, studentSemester) =>
    `Elective for ${origin % 2 ? 'odd' : 'even'} semesters (origin ${origin}); student is in semester ${studentSemester}`,
  NOT_IN_PLAN: (major) => `Not in the ${major} study plan`,
  IN_EXTRA_HOURS: MANDATORY_MESSAGES.IN_EXTRA_HOURS,
  REMOVAL_APPROVED: 'Deferred: an approved removal applies this term',
})

const { CURRENT, PASSED } = COURSE_RECORD_STATUS
const idOf = (value) => String(value?._id ?? value)

// ---- Pure functions (unit-tested without a database) ----

// The course's semester in this major's plan: a number, null (in the plan with no
// fixed semester, e.g. electives) or undefined (not in the plan).
export function placementOf(course, major) {
  const placement = course.curriculum?.find((entry) => entry.major === major)
  return placement ? (placement.semester ?? null) : undefined
}

// Fits in what remains of the allowance: null when there is no allowance (semesters
// 1-2); a course already in the draft is already counted, so it fits.
export function fitsRemaining({ creditHours, remaining, inDraft }) {
  if (remaining == null) return null
  if (inDraft) return true
  return creditHours <= remaining
}

// Semester progression for a course in the student's plan (`placement` is its semester
// there, or null). Core and humanities: SEMESTER_AHEAD (D2); a course with no fixed
// semester has nothing to compare. Electives: the parity rule above. `rules` defaults
// to ELECTIVE_RULES; tests pass other values.
// 9 or 10 from the elective's recommended (curriculum) semester for the student's
// major; null (no origin, any semester) for null or any other value. Never inferred
// from the course code.
export const electiveOrigin = (placement) =>
  ELECTIVE_ORIGIN_SEMESTERS.includes(placement) ? placement : null

export function semesterReasons(course, placement, semester, rules = ELECTIVE_RULES) {
  const reasons = []
  if (course.courseType !== COURSE_TYPES.ELECTIVE) {
    if (placement != null && placement - semester > SEMESTER_PROGRESSION_MAX_AHEAD) {
      reasons.push([REASONS.SEMESTER_AHEAD, MESSAGES.SEMESTER_AHEAD(placement, semester)])
    }
    return reasons
  }
  const origin = electiveOrigin(placement)
  if (origin == null || !Number.isInteger(semester) || semester < 1) return reasons
  if (!rules.early && origin - semester > SEMESTER_PROGRESSION_MAX_AHEAD) {
    reasons.push([REASONS.SEMESTER_AHEAD, MESSAGES.SEMESTER_AHEAD(origin, semester)])
  }
  if (rules.parity && origin % 2 !== semester % 2) {
    reasons.push([REASONS.ELECTIVE_PARITY, MESSAGES.ELECTIVE_PARITY(origin, semester)])
  }
  return reasons
}

// Every reason a course is not eligible, in REASON_ORDER. Empty means eligible.
export function reasonsFor(course, context, rules = ELECTIVE_RULES) {
  const { major, semester, termSeason, offeringOf, passed, inProgress, mandatory } = context
  const { approvedRemoval, extraHoursOf } = context
  const courseId = idOf(course)
  const reasons = []
  const add = (reasonCode, reason) => reasons.push({ reasonCode, reason })

  const notOffered = notOfferedReason({ course, offering: offeringOf.get(courseId), termSeason })
  if (notOffered) add(OFFERING_REASON[notOffered], NOT_OFFERED.text[notOffered](termSeason))
  if (passed.has(courseId)) add(REASONS.COMPLETED, MESSAGES.COMPLETED)
  if (EXCLUDE_MANDATORY_CANDIDATES && mandatory.has(courseId)) {
    add(REASONS.MANDATORY, MESSAGES.MANDATORY)
  }
  if (inProgress.has(courseId)) add(REASONS.IN_PROGRESS, MESSAGES.IN_PROGRESS)
  const missing = (course.prerequisites ?? []).filter((p) => !passed.has(idOf(p)))
  if (PREREQ_MUST_BE_PASSED && missing.length) {
    add(REASONS.PREREQ_UNMET, MESSAGES.PREREQ_UNMET(missing.map((p) => p.code ?? idOf(p))))
  }
  const placement = placementOf(course, major)
  if (placement !== undefined) {
    for (const [reasonCode, reason] of semesterReasons(course, placement, semester, rules)) {
      add(reasonCode, reason)
    }
  }
  if (placement === undefined) add(REASONS.NOT_IN_PLAN, MESSAGES.NOT_IN_PLAN(major))
  const extraHours = extraHoursOf.get(courseId)
  if (EXCLUDE_EXTRA_HOURS_COURSES && extraHours) {
    add(REASONS.IN_EXTRA_HOURS, MESSAGES.IN_EXTRA_HOURS(extraHours))
  }
  if (APPROVED_REMOVAL_EXCLUDES && approvedRemoval.has(courseId)) {
    add(REASONS.REMOVAL_APPROVED, MESSAGES.REMOVAL_APPROVED)
  }
  return reasons
}

// Course ID -> the first live extra-hours request (D4) that contains it.
function extraHoursByCourse(requests) {
  const result = new Map()
  for (const request of requests) {
    if (!EXTRA_HOURS_EXCLUDED.includes(request.decision)) continue
    for (const item of request.items ?? []) {
      if (!result.has(idOf(item.course))) result.set(idOf(item.course), request)
    }
  }
  return result
}

const bySemesterThenCode = (a, b) =>
  (a.curriculumSemester ?? Infinity) - (b.curriculumSemester ?? Infinity) ||
  a.code.localeCompare(b.code)

// Splits the courses into eligible and excluded. `courses` need code, name,
// creditHours, courseType, curriculum, offeringSeasons and prerequisites (populated
// with code); `records` are all attempts with `course` populated (req 61 shape);
// `offerings` this term's offerings (any status); `entries` the draft's entries.
// Only courses offered this term or in the student's plan are considered.
export function buildEligibleCourses({
  major,
  semester,
  termSeason,
  courses = [],
  offerings = [],
  records = [],
  removals = [],
  extraHoursRequests = [],
  entries = [],
  remaining = null,
  rules = ELECTIVE_RULES,
}) {
  const offeringOf = new Map(offerings.map((offering) => [idOf(offering.course), offering]))
  const passed = new Set(records.filter((r) => r.status === PASSED).map((r) => idOf(r.course)))
  const inProgress = new Set(
    records
      .filter((r) => r.status === CURRENT && !passed.has(idOf(r.course)))
      .map((r) => idOf(r.course)),
  )
  const approvedRemoval = new Set(
    removals.filter((r) => r.status === REQUEST_DECISION.APPROVED).map((r) => idOf(r.course)),
  )
  // Req 61's classification (failed then passed is resolved); an approved removal
  // ends the obligation (req 63 C2).
  const mandatory = new Set(
    getMandatoryCourseCandidates(records)
      .map(({ course }) => idOf(course))
      .filter((courseId) => !approvedRemoval.has(courseId)),
  )
  const inDraft = new Set(
    entries
      .filter((entry) => !entry.isMandatory && !entry.extraHoursRequest)
      .map((entry) => idOf(entry.course)),
  )
  const context = {
    major,
    semester,
    termSeason,
    offeringOf,
    passed,
    inProgress,
    mandatory,
    approvedRemoval,
    extraHoursOf: extraHoursByCourse(extraHoursRequests),
  }

  const eligible = []
  const excluded = []
  const seen = new Set()
  for (const course of courses) {
    const courseId = idOf(course)
    if (seen.has(courseId)) continue
    seen.add(courseId)
    const offering = offeringOf.get(courseId)
    const placement = placementOf(course, major)
    if (!offering && placement === undefined) continue

    const shared = {
      courseId: course._id,
      code: course.code,
      name: course.name ?? null,
      creditHours: course.creditHours,
      curriculumSemester: placement ?? null,
      courseType: course.courseType ?? null,
      inDraft: inDraft.has(courseId),
    }
    const reasons = reasonsFor(course, context, rules)
    if (reasons.length === 0) {
      eligible.push({
        ...shared,
        offeringId: offering._id,
        prerequisites: (course.prerequisites ?? []).map((p) => p.code ?? idOf(p)),
        // D6: a flag only; req 71 enforces the allowance.
        fitsRemaining: SHOW_EVEN_IF_ALLOWANCE_FULL
          ? fitsRemaining({ creditHours: course.creditHours, remaining, inDraft: shared.inDraft })
          : null,
      })
    } else {
      excluded.push({
        ...shared,
        reasonCode: reasons[0].reasonCode,
        reason: reasons[0].reason,
        allReasons: reasons,
      })
    }
  }
  return { courses: eligible.sort(bySemesterThenCode), excluded: excluded.sort(bySemesterThenCode) }
}

// ---- Response shapes: allow-listed fields only ----

export function toStudentInfo(student) {
  return {
    _id: student._id,
    studentId: student.studentId,
    name: student.fullName,
    semester: student.currentSemester ?? null,
    major: student.major ?? null,
  }
}

export function toTermInfo(term) {
  return {
    _id: term._id,
    name: `${SEASON_LABELS[term.season] ?? term.season} ${term.academicYear}`,
    academicYear: term.academicYear,
    season: term.season,
  }
}

export function toDraftInfo(schedule) {
  return {
    exists: Boolean(schedule),
    status: schedule?.status ?? null,
    reopened: Boolean(schedule?.reopenedAt),
  }
}

// ---- Database steps (reads only) ----

const COURSE_FIELDS = 'code name creditHours courseType curriculum offeringSeasons prerequisites'

async function loadStudent(studentId) {
  const student = await findAdvisingStudent(studentId)
  const academic = await User.findById(student._id).select('major currentSemester gpa').lean()
  return { ...student, ...academic, _id: student._id }
}

function loadSchedule(studentId, termId) {
  return StudentSchedule.findOne({ student: studentId, term: termId })
    .select('status entries bachelorProject reopenedAt')
    .populate('entries.course', 'code name creditHours')
    .lean()
}

async function loadSources(student, term) {
  const [offerings, records, removals, extraHoursRequests] = await Promise.all([
    CourseOffering.find({ term: term._id }).select('course publicationStatus').lean(),
    // All attempts: a passed retake resolves earlier failures (same query as req 63).
    AcademicRecord.find({ student: student._id })
      .select('course academicYear season status grade')
      .populate('course', 'code name creditHours offeringSeasons')
      .sort({ academicYear: -1, _id: 1 })
      .lean(),
    MandatoryRemovalRequest.find({ student: student._id, term: term._id })
      .select('course status')
      .lean(),
    ExtraHoursRequest.find({
      student: student._id,
      term: term._id,
      decision: { $in: EXTRA_HOURS_EXCLUDED },
    })
      .select('reference decision items.course withBachelorProject')
      .lean(),
  ])
  const offeredIds = offerings.map((offering) => offering.course)
  const courses = await Course.find({
    $or: [{ _id: { $in: offeredIds } }, { 'curriculum.major': student.major }],
  })
    .select(COURSE_FIELDS)
    .populate('prerequisites', 'code')
    .lean()
  return { courses, offerings, records, removals, extraHoursRequests }
}

// For req 71 (Layal) and the GET route. Checks the student (400/404) and the term
// (400/404) the same way as reqs 62 and 63; who may call is checked by the route.
export async function getEligibleCourses({ studentId, termId }) {
  const student = await loadStudent(studentId)
  const term = await resolveTerm(termId)
  const schedule = await loadSchedule(student._id, term._id)
  const entries = schedule?.entries ?? []
  const allowanceInfo = getAllowance(student.currentSemester, student.gpa)
  const summary = getRemainingAllowance({
    allowance: allowanceInfo.allowance,
    entries,
    bachelorProject: schedule?.bachelorProject ?? null,
  })

  const declared = student.major && student.major !== MAJORS.UNDECLARED
  const lists = declared
    ? buildEligibleCourses({
        major: student.major,
        semester: student.currentSemester,
        termSeason: term.season,
        entries,
        remaining: summary.remaining,
        ...(await loadSources(student, term)),
      })
    : { courses: [], excluded: [] }

  return {
    student: toStudentInfo(student),
    term: toTermInfo(term),
    allowance: summary.allowance,
    allowanceNote: allowanceInfo.note,
    usedMandatory: summary.usedMandatory,
    usedOther: summary.usedOther,
    remaining: summary.remaining,
    draft: toDraftInfo(schedule),
    message: declared ? null : UNDECLARED_MAJOR_MESSAGE,
    ...lists,
  }
}
