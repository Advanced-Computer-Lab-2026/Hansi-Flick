import mongoose from 'mongoose'
import {
  COURSE_RECORD_STATUS,
  COURSE_TYPES,
  EXTRA_HOURS_DECISION,
  REFERENCE_PREFIXES,
  ROLES,
  SCHEDULE_STATUS,
  SEASONS,
} from '../constants/index.js'
import {
  AcademicRecord,
  Course,
  ExtraHoursRequest,
  StudentSchedule,
  Term,
  User,
} from '../models/index.js'
import AppError from '../utils/app-error.js'
import { nextReference } from '../utils/next-reference.js'
import {
  BACHELOR_ELIGIBILITY,
  getBachelorEligibility,
  getProbation,
} from './advising-details.service.js'

// Owner: Mohy (req 60). An Advisor or Coordinator adds the bachelor project to an
// eligible advising student's draft schedule, picks Winter or Spring, and may add up
// to four courses with it (at most two core and two humanities). Those courses are
// extra hours: they go into an ExtraHoursRequest (Galaby's approval flow, Adham's
// payment flow) and never straight into the schedule's entries (req 87).
//
// Source rules (requirements sheet, rows 59-60) and Mohy's assumptions pending the
// TA (A1-A12) each live in one named constant or check below, so a ruling from the
// TA changes one place.

// Source requirement (req 60): Winter or Spring. Values are the SEASONS constants,
// matched exactly (lowercase); "Winter" or "summer" are rejected.
export const BACHELOR_SEASONS = Object.freeze([SEASONS.WINTER, SEASONS.SPRING])

// Source requirement (req 60): up to four courses, at most two core and two humanities.
export const BACHELOR_COURSE_LIMITS = Object.freeze({
  total: 4,
  [COURSE_TYPES.CORE]: 2,
  [COURSE_TYPES.HUMA]: 2,
})

// Assumption A5: core = courseType core, humanities = courseType huma (the catalogue
// marks German, Seminar, Introduction to Management and Project Management as huma).
// Electives are not allowed with the project.
export const BACHELOR_COURSE_TYPES = Object.freeze([COURSE_TYPES.CORE, COURSE_TYPES.HUMA])

// Assumption A10: adding, changing or removing only while the schedule is a draft.
export const EDITABLE_SCHEDULE_STATUSES = Object.freeze([SCHEDULE_STATUS.DRAFT])

// Assumption A9 (+ open question for the TA): a linked request in one of these
// decisions locks the project's courses and blocks removal. Pending is A9; approved
// is included so an approved or paid request is never left without its project.
// Rejected and withdrawn requests are finished, so new courses start a new request.
export const LOCKING_REQUEST_DECISIONS = Object.freeze([
  EXTRA_HOURS_DECISION.PENDING,
  EXTRA_HOURS_DECISION.APPROVED,
])

// Assumption A2: an eligible probation student may take the project, but no extra
// courses with it (req 83 bans extra hours on probation). A missing GPA can't rule
// probation out, so extra courses are refused then too.
export const PROBATION_BLOCKS_EXTRA_COURSES = true

// Who may change the project (req 60's stakeholders).
export const BACHELOR_PROJECT_ROLES = Object.freeze([ROLES.ADVISOR, ROLES.COORDINATOR])

const { FAILED, PASSED } = COURSE_RECORD_STATUS
const SCHEDULE_STATUS_TEXT = {
  [SCHEDULE_STATUS.READY_FOR_STUDENT_REVIEW]: 'ready for student review',
  [SCHEDULE_STATUS.PROCESSED]: 'processed',
}
const COURSE_TYPE_TEXT = { [COURSE_TYPES.CORE]: 'core', [COURSE_TYPES.HUMA]: 'humanities' }
const isObjectId = (value) => typeof value === 'string' && mongoose.isObjectIdOrHexString(value)

// ---------------------------------------------------------------------------
// Pure rules (no database)
// ---------------------------------------------------------------------------

// The request body: { season, courses: [courseId] }. Returns the clean values or
// throws 400 with one error per field.
export function parseBachelorProjectInput(body) {
  const errors = []
  const season = body?.season
  if (season === undefined || season === null || season === '') {
    errors.push({ field: 'season', message: 'Choose Winter or Spring' })
  } else if (!BACHELOR_SEASONS.includes(season)) {
    errors.push({
      field: 'season',
      message: `Season must be one of: ${BACHELOR_SEASONS.join(', ')}`,
    })
  }

  const rawCourses = body?.courses ?? []
  let courses = []
  if (!Array.isArray(rawCourses)) {
    errors.push({ field: 'courses', message: 'Courses must be a list of course IDs' })
  } else if (!rawCourses.every(isObjectId)) {
    errors.push({ field: 'courses', message: 'Every course must be a valid course ID' })
  } else if (new Set(rawCourses.map(String)).size !== rawCourses.length) {
    errors.push({ field: 'courses', message: 'The same course is listed more than once' })
  } else if (rawCourses.length > BACHELOR_COURSE_LIMITS.total) {
    errors.push({
      field: 'courses',
      message: `At most ${BACHELOR_COURSE_LIMITS.total} courses can be taken with the bachelor project`,
    })
  } else {
    courses = rawCourses.map(String)
  }

  if (errors.length) throw new AppError(400, errors[0].message, errors)
  return { season, courses }
}

// Each picked course must be core or humanities, within the per-type limits.
export function checkCourseMix(courses) {
  for (const course of courses) {
    if (!BACHELOR_COURSE_TYPES.includes(course.courseType)) {
      throw new AppError(
        400,
        `${course.code} is not a core or humanities course. Only core and humanities courses can be taken with the bachelor project`,
        [{ field: 'courses', message: `${course.code} is not allowed` }],
      )
    }
  }
  for (const type of BACHELOR_COURSE_TYPES) {
    const count = courses.filter((course) => course.courseType === type).length
    if (count > BACHELOR_COURSE_LIMITS[type]) {
      throw new AppError(
        400,
        `At most ${BACHELOR_COURSE_LIMITS[type]} ${COURSE_TYPE_TEXT[type]} courses can be taken with the bachelor project (${count} selected)`,
        [{ field: 'courses', message: `Too many ${COURSE_TYPE_TEXT[type]} courses` }],
      )
    }
  }
}

// One student's attempts reduced to the courses they passed and the ones they failed
// without a later pass (A12: those are repeats).
export function summarizeAttempts(records) {
  const passed = new Set()
  const failed = new Set()
  for (const record of records) {
    const courseId = String(record.course?._id ?? record.course)
    if (record.status === PASSED) passed.add(courseId)
    if (record.status === FAILED) failed.add(courseId)
  }
  for (const courseId of passed) failed.delete(courseId)
  return { passed, failed }
}

// Mohy's ruling: every picked course must be in the student's own study plan, so a
// CSEN student can't take a DMET-only core course with the project.
export function checkCoursesInMajor(courses, major) {
  for (const course of courses) {
    if (!course.curriculum?.some((placement) => placement.major === major)) {
      throw new AppError(400, `${course.code} is not in the ${major} study plan`, [
        { field: 'courses', message: `${course.code} is not in the ${major} study plan` },
      ])
    }
  }
}

// Completed courses and courses already on the schedule can't be taken again.
export function checkCoursesAvailable(courses, { passed, scheduledCourseIds }) {
  for (const course of courses) {
    if (passed.has(String(course._id))) {
      throw new AppError(409, `${course.code} is already completed`, [
        { field: 'courses', message: `${course.code} is already completed` },
      ])
    }
    if (scheduledCourseIds.has(String(course._id))) {
      throw new AppError(409, `${course.code} is already on this schedule`, [
        { field: 'courses', message: `${course.code} is already on this schedule` },
      ])
    }
  }
}

// A10: the schedule must be a draft to change the project.
export function editBlockedReason(schedule) {
  if (!schedule) return 'Create a draft schedule for this term before adding the bachelor project'
  if (!EDITABLE_SCHEDULE_STATUSES.includes(schedule.status)) {
    const status = SCHEDULE_STATUS_TEXT[schedule.status] ?? schedule.status
    return `The schedule is ${status}. Reopen it as a draft before changing the bachelor project`
  }
  return null
}

const isLocking = (request) =>
  Boolean(request) && LOCKING_REQUEST_DECISIONS.includes(request.decision)

const sameCourses = (request, courseIds) => {
  const current = (request?.items ?? []).map((item) => String(item.course?._id ?? item.course))
  return current.length === courseIds.length && current.every((id) => courseIds.includes(id))
}

const elsewhereMessage = (other) =>
  `The bachelor project is already on the student's ${other.term?.academicYear ?? 'other'} schedule. A student takes it only once`

const lockedMessage = (request, action) =>
  `Extra-hours request ${request.reference} for the bachelor project courses is ${request.decision}. ${action} is blocked until it is rejected or withdrawn`

// ---------------------------------------------------------------------------
// Database
// ---------------------------------------------------------------------------

async function loadStudent(studentId) {
  if (!mongoose.isObjectIdOrHexString(studentId)) throw new AppError(400, 'Invalid student ID')
  const student = await User.findById(studentId)
    .select('fullName studentId role major currentSemester gpa')
    .lean()
  if (!student || student.role !== ROLES.ADVISING_STUDENT) {
    throw new AppError(404, 'Advising student not found')
  }
  return student
}

async function loadTerm(termId) {
  if (termId !== undefined && !mongoose.isObjectIdOrHexString(termId)) {
    throw new AppError(400, 'Invalid term ID')
  }
  const term = termId ? await Term.findById(termId).lean() : await Term.findCurrent()
  if (!term) throw new AppError(404, termId ? 'Term not found' : 'No academic term is configured')
  return term
}

// Everything the rules need, read once. Eligibility is worked out now, never stored (A6).
async function loadContext(studentId, termId) {
  const student = await loadStudent(studentId)
  const term = await loadTerm(termId)
  const [schedule, records, catalogue, request, projectElsewhere] = await Promise.all([
    StudentSchedule.findOne({ student: student._id, term: term._id }),
    AcademicRecord.find({ student: student._id }).select('course status').lean(),
    Course.find().select('code name creditHours courseType curriculum').lean(),
    // A1/A8: the request linked to this term's project.
    ExtraHoursRequest.findOne({ student: student._id, term: term._id, withBachelorProject: true })
      .sort({ createdAt: -1 })
      .lean(),
    // A6: one bachelor project per student, across terms.
    StudentSchedule.findOne({
      student: student._id,
      term: { $ne: term._id },
      bachelorProject: { $exists: true, $ne: null },
    })
      .select('term bachelorProject')
      .populate('term', 'academicYear season')
      .lean(),
  ])
  const eligibility = getBachelorEligibility({ major: student.major, records, courses: catalogue })
  return {
    student,
    term,
    schedule,
    catalogue,
    request,
    projectElsewhere,
    eligibility,
    attempts: summarizeAttempts(records),
    probation: getProbation(student.currentSemester, student.gpa).probation,
  }
}

const publicCourse = (course) => ({
  _id: course._id,
  code: course.code,
  name: course.name,
  creditHours: course.creditHours,
  courseType: course.courseType,
})

function publicRequest(request, catalogue) {
  if (!request) return null
  const byId = new Map(catalogue.map((course) => [String(course._id), course]))
  return {
    _id: request._id,
    reference: request.reference,
    decision: request.decision,
    settlementStatus: request.settlementStatus ?? null,
    items: request.items.map((item) => {
      const course = byId.get(String(item.course?._id ?? item.course))
      return {
        course: course ? publicCourse(course) : { _id: item.course },
        creditHours: item.creditHours,
        isRepeat: item.isRepeat,
        pricePerHour: item.pricePerHour,
        subtotal: item.subtotal,
      }
    }),
    totalHours: request.totalHours,
    totalAmount: request.totalAmount,
    createdAt: request.createdAt,
  }
}

// The state the GET endpoint returns and the page shows. Only public fields.
function describe(context) {
  const { student, term, schedule, catalogue, request, projectElsewhere, eligibility, attempts } =
    context
  const scheduledCourseIds = new Set((schedule?.entries ?? []).map((e) => String(e.course)))
  const eligible = eligibility.status === BACHELOR_ELIGIBILITY.ELIGIBLE
  let blockedReason = editBlockedReason(schedule)
  if (!blockedReason && projectElsewhere) blockedReason = elsewhereMessage(projectElsewhere)
  if (!blockedReason && !schedule.bachelorProject && !eligible) {
    blockedReason = 'The student is not eligible for the bachelor project'
  }

  return {
    student: {
      _id: student._id,
      fullName: student.fullName,
      studentId: student.studentId,
      major: student.major ?? null,
      currentSemester: student.currentSemester ?? null,
    },
    term: { _id: term._id, academicYear: term.academicYear, season: term.season },
    schedule: schedule ? { _id: schedule._id, status: schedule.status } : null,
    bachelorProject: schedule?.bachelorProject?.season
      ? { season: schedule.bachelorProject.season }
      : null,
    eligibility,
    probation: context.probation,
    extraHoursRequest: publicRequest(request, catalogue),
    coursesLocked: isLocking(request),
    canEdit: blockedReason === null,
    blockedReason,
    limits: BACHELOR_COURSE_LIMITS,
    seasons: BACHELOR_SEASONS,
    // Picker: core and humanities courses in the student's plan they haven't passed
    // and aren't already taking (a convenience; the server checks every pick anyway).
    availableCourses: catalogue
      .filter(
        (course) =>
          BACHELOR_COURSE_TYPES.includes(course.courseType) &&
          course.curriculum?.some((placement) => placement.major === student.major) &&
          !attempts.passed.has(String(course._id)) &&
          !scheduledCourseIds.has(String(course._id)),
      )
      .sort((a, b) => a.courseType.localeCompare(b.courseType) || a.code.localeCompare(b.code))
      .map((course) => ({
        ...publicCourse(course),
        isRepeat: attempts.failed.has(String(course._id)),
      })),
  }
}

export async function getBachelorProject(studentId, termId) {
  return describe(await loadContext(studentId, termId))
}

// Adds the project, or changes its season or courses. Returns { created, state }.
export async function saveBachelorProject(studentId, termId, body, user) {
  const input = parseBachelorProjectInput(body)
  const context = await loadContext(studentId, termId)
  const { student, term, schedule, catalogue, request, attempts, eligibility } = context

  // A7 + A10
  const blocked = editBlockedReason(schedule)
  if (blocked) throw new AppError(409, blocked)

  // A6
  if (context.projectElsewhere) throw new AppError(409, elsewhereMessage(context.projectElsewhere))

  // Source requirement (req 59 rule, req 60 "eligible student"), checked live.
  if (eligibility.status !== BACHELOR_ELIGIBILITY.ELIGIBLE) {
    throw new AppError(
      409,
      'The student is not eligible for the bachelor project',
      eligibility.reasons.map((message) => ({ field: 'eligibility', message })),
    )
  }

  const byId = new Map(catalogue.map((course) => [String(course._id), course]))
  const courses = input.courses.map((id) => byId.get(id))
  const missing = input.courses.filter((id) => !byId.has(id))
  if (missing.length) {
    throw new AppError(404, 'Course not found', [
      { field: 'courses', message: `No course with ID ${missing[0]}` },
    ])
  }
  checkCourseMix(courses)
  checkCoursesInMajor(courses, student.major)
  checkCoursesAvailable(courses, {
    passed: attempts.passed,
    scheduledCourseIds: new Set(schedule.entries.map((entry) => String(entry.course))),
  })

  // A2 + A13
  if (PROBATION_BLOCKS_EXTRA_COURSES && courses.length > 0 && context.probation !== false) {
    throw new AppError(
      409,
      context.probation === null
        ? "The student's GPA is missing, so probation can't be ruled out. Extra courses can't be added with the bachelor project"
        : "Students on probation can't take extra courses with the bachelor project",
    )
  }

  // A9: a pending (or approved) request locks the courses; the season can still change.
  const locked = isLocking(request)
  if (locked && !sameCourses(request, input.courses)) {
    throw new AppError(409, lockedMessage(request, 'Changing the courses'))
  }

  // A15: a second POST on the same draft updates it.
  const created = !schedule.bachelorProject

  // A1, A8, A11, A12, A14: new courses (and no live request) start a pending request
  // for the draft's term, requested by whoever adds them. Only the model's own fields
  // and initial decision are used. Built fresh for every transaction attempt.
  const needsRequest = !locked && courses.length > 0
  const buildRequest = () =>
    new ExtraHoursRequest({
      reference: 'pending',
      student: student._id,
      term: term._id,
      requestedBy: user._id,
      withBachelorProject: true,
      items: courses.map((course) => ({
        course: course._id,
        creditHours: course.creditHours,
        isRepeat: attempts.failed.has(String(course._id)),
      })),
    })

  // Validate both before the transaction, so a bad value fails fast with a 400.
  schedule.bachelorProject = { season: input.season }
  await schedule.validate()
  if (needsRequest) await buildRequest().validate()

  // The schedule and the request are saved together or not at all. The schedule is
  // always written (markModified), so two concurrent POSTs for one student conflict
  // and MongoDB retries the later one, which then finds the first one's request.
  const newRequest = await inTransaction(async (session) => {
    schedule.bachelorProject = { season: input.season }
    schedule.markModified('bachelorProject')
    await schedule.save({ session })
    if (!needsRequest) return null
    await assertNoLiveRequest(student._id, term._id, session, 'Adding courses')
    const fresh = buildRequest()
    fresh.reference = await nextReference(REFERENCE_PREFIXES.EXTRA_HOURS_REQUEST)
    await fresh.save({ session })
    return fresh
  })

  return {
    created,
    requestReference: newRequest?.reference ?? null,
    state: describe({ ...context, request: newRequest ? newRequest.toObject() : request }),
  }
}

// Runs `work` in a MongoDB transaction: every change is saved or none is (the same
// helper as services/templates.service.js).
async function inTransaction(work) {
  const session = await mongoose.startSession()
  try {
    let result
    await session.withTransaction(async () => {
      result = await work(session)
    })
    return result
  } finally {
    await session.endSession()
  }
}

// Re-checked inside the transaction, right before writing: a pending or approved
// bachelor request created since the page loaded (e.g. a double click) blocks this.
async function assertNoLiveRequest(studentId, termId, session, action) {
  const live = await ExtraHoursRequest.findOne({
    student: studentId,
    term: termId,
    withBachelorProject: true,
    decision: { $in: LOCKING_REQUEST_DECISIONS },
  })
    .select('reference decision')
    .session(session)
    .lean()
  if (live) throw new AppError(409, lockedMessage(live, action))
}

export async function removeBachelorProject(studentId, termId) {
  const context = await loadContext(studentId, termId)
  const { schedule, request } = context
  const blocked = editBlockedReason(schedule)
  if (blocked) throw new AppError(409, blocked)
  if (!schedule.bachelorProject) {
    throw new AppError(404, 'This schedule has no bachelor project')
  }
  // A9
  if (isLocking(request)) throw new AppError(409, lockedMessage(request, 'Removing the project'))

  // Same transaction pattern, so a request added concurrently can't be orphaned.
  await inTransaction(async (session) => {
    schedule.bachelorProject = undefined
    await schedule.save({ session })
    await assertNoLiveRequest(
      context.student._id,
      context.term._id,
      session,
      'Removing the project',
    )
  })
  return describe(context)
}
