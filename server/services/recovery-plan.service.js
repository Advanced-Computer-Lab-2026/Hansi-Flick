import mongoose from 'mongoose'
import {
  COURSE_RECORD_STATUS,
  GPA_SCALE,
  NOTIFICATION_TYPES,
  PROBATION_GPA_THRESHOLD,
  RECOVERY_PLAN_PROGRESS,
  RECOVERY_PLAN_STATUS,
  REFERENCE_PREFIXES,
  ROLES,
  SEASONS,
} from '../constants/index.js'
import { Course, RecoveryPlan, Term, User } from '../models/index.js'
import AppError from '../utils/app-error.js'
import { nextReference } from '../utils/next-reference.js'
import {
  buildWhatIfOptions,
  findStudent,
  loadProjectionData,
  projectFromData,
  taughtInSeason,
  toGrade,
} from './academic-projection.service.js'
import { getAllowance, getProbation } from './advising-details.service.js'
import { resolveTerm } from './draft-schedule.service.js'
import { notify } from './notification.service.js'

// Owner: Mohy (MS3 Recovery). An assigned Advisor's recovery plan for a student on
// probation: the Advisor creates and edits it as a draft, the student accepts it, the
// Advisor enters mid-term grades and the plan's projected GPA and progress follow.
// GPA, probation and allowance come from the shared projection and req 59 functions.

// ---- Assumptions (Mohy): one constant each ----

// R1: probation and the allowance are judged for the student's current semester and
// stored GPA (the term the plan runs in), not the projection's semester + 1.
export const PLAN_SEMESTER_OFFSET = 0
// R2: the plan's courses must fit in its own maxCreditHours.
export const COURSE_HOURS_WITHIN_MAX = true
// R3: a plan course the student isn't taking yet (not current, not a retake) is
// projected as an added course, so it must be in the student's study plan (W7).
export const UNREGISTERED_COURSE_IS_ADDED = true
// R4: projectedGpa is filled at creation from the target grades; progress stays
// notStarted until the first mid-term grade.
export const PROJECT_TARGETS_ON_CREATE = true
// R5: sending a mid-term grade of null clears it (back to the target grade).
export const NULL_CLEARS_MIDTERM = true
// Mid-term marks are entered as a percentage (0-100) and converted to the GUC grade
// with this table; a boundary goes to the higher grade (78 → B, 77.9 → B-).
export const MIDTERM_PERCENT_SCALE = Object.freeze([
  Object.freeze({ min: 94, letter: 'A+', grade: 0.7 }),
  Object.freeze({ min: 90, letter: 'A', grade: 1.0 }),
  Object.freeze({ min: 86, letter: 'A-', grade: 1.3 }),
  Object.freeze({ min: 82, letter: 'B+', grade: 1.7 }),
  Object.freeze({ min: 78, letter: 'B', grade: 2.0 }),
  Object.freeze({ min: 74, letter: 'B-', grade: 2.3 }),
  Object.freeze({ min: 70, letter: 'C+', grade: 2.7 }),
  Object.freeze({ min: 65, letter: 'C', grade: 3.0 }),
  Object.freeze({ min: 60, letter: 'C-', grade: 3.3 }),
  Object.freeze({ min: 55, letter: 'D+', grade: 3.7 }),
  Object.freeze({ min: 50, letter: 'D', grade: 4.0 }),
  Object.freeze({ min: 0, letter: 'F', grade: 5.0 }),
])
export const MIDTERM_PERCENT_RANGE = Object.freeze({ min: 0, max: 100 })
// R10: the entered percentage is stored only once RecoveryPlan has
// courses[].midtermPercentage (shared-model change pending); midtermGrade always holds
// the converted GUC grade.
export const STORES_MIDTERM_PERCENTAGE = Boolean(
  RecoveryPlan.schema.path('courses')?.schema?.path('midtermPercentage'),
)
// R6: who may view a student's plans: the student themself, any Advisor (read-only
// unless assigned, like the other workspace tabs) and Coordinators.
export const VIEW_ROLES = Object.freeze([ROLES.COORDINATOR, ROLES.ADVISOR])
// R7: the student's notifications open their Academic record's Recovery plan tab; the
// Advisor's open that student's workspace on the same tab.
export const RECOVERY_TAB = 'recovery-plan'
export const studentPlanLink = () => `/academic-record?tab=${RECOVERY_TAB}`
export const advisorPlanLink = (plan) => `/students/${idOf(plan.student)}?tab=${RECOVERY_TAB}`
// R8: the term is the one in the body (`term`), otherwise the current term. Only a term
// that hasn't ended (the current one or a later one) can be chosen.
export const TERM_FROM_BODY_OR_CURRENT = true
// R9: every plan course must be taught in the plan's term (taughtInSeason).
const SEASON_NAMES = Object.freeze({ [SEASONS.WINTER]: 'winter', [SEASONS.SPRING]: 'spring' })

// Every plan course must be taught in the plan's term (R9).
export function checkTermCourses(student, term, courses, data) {
  const byId = new Map(data.courses.map((course) => [idOf(course._id), course]))
  // A course the student hasn't taken yet needs its required courses passed first
  // (retakes and current courses were already allowed when first taken).
  const passed = new Set(
    data.records.filter((record) => record.status === PASSED).map((record) => idOf(record.course)),
  )
  const taken = new Set(data.records.map((record) => idOf(record.course)))
  const blocked = courses
    .map((entry) => byId.get(idOf(entry.course)))
    .filter((course) => course && !taken.has(idOf(course._id)))
    .map((course) => ({
      course,
      missing: (course.prerequisites ?? []).filter((id) => !passed.has(idOf(id))),
    }))
    .filter(({ missing }) => missing.length)
  if (blocked.length) {
    const { course, missing } = blocked[0]
    const codes = missing.map((id) => byId.get(idOf(id))?.code ?? 'a required course')
    throw fieldError('courses', `${course.code} needs ${codes.join(', ')} passed first`)
  }
  // A course the student is taking right now is taught this term, whatever its
  // study-plan semester says, so the season rule never blocks it.
  const current = new Set(
    data.records.filter((record) => record.status === CURRENT).map((r) => idOf(r.course)),
  )
  const wrong = courses
    .map((entry) => byId.get(idOf(entry.course)))
    .filter(
      (course) =>
        course &&
        !current.has(idOf(course._id)) &&
        !taughtInSeason(course, student.major, term.season),
    )
  if (wrong.length) {
    const codes = wrong.map((course) => course.code).join(', ')
    const other = term.season === SEASONS.WINTER ? SEASONS.SPRING : SEASONS.WINTER
    throw fieldError(
      'courses',
      `${codes} ${wrong.length === 1 ? 'is' : 'are'} only taught in ${SEASON_NAMES[other]}, not in this plan's term`,
    )
  }
}

// The terms a plan can be for: started = its classes have begun; hasOpenPlan = the
// student already has an open plan for it, so no second one (one per semester).
export const planTermChoices = (terms, openTermIds, now = new Date()) =>
  terms.map((choice) => ({
    _id: choice._id,
    academicYear: choice.academicYear,
    season: choice.season,
    started: new Date(choice.termStart) <= now,
    hasOpenPlan: openTermIds.has(String(choice._id)),
  }))

// How many terms the form offers: the current one and the next.
const PLAN_TERM_CHOICES = 2
// R9: "accepted" and "off track" go to the student's current assigned Advisor; only a
// student with no assigned Advisor falls back to the plan's creator.
export const advisorToNotify = (plan, student) => student?.assignedAdvisor ?? plan.advisor

const { DRAFT, ACTIVE, COMPLETED, CANCELLED } = RECOVERY_PLAN_STATUS
const { NOT_STARTED, ON_TRACK, OFF_TRACK } = RECOVERY_PLAN_PROGRESS
const { CURRENT, PASSED } = COURSE_RECORD_STATUS
const NOTE_MAX = 2000
const NAME_MAX = 80
const CANCEL_REASON_MAX = 500
// request.plugin caps history notes at 1,000 characters; the plan keeps the full note.
const HISTORY_NOTE_MAX = 1000

export const MESSAGES = Object.freeze({
  INVALID_PLAN: 'Invalid recovery plan ID',
  PLAN_NOT_FOUND: 'Recovery plan not found',
  ONLY_ASSIGNED_ADVISOR: 'Only the assigned Advisor can create a plan',
  ONLY_CURRENT_ADVISOR: 'Only the assigned Advisor can edit',
  WAITING_FOR_STUDENT: 'Waiting for the student to accept',
  ONLY_STUDENT: 'Only the student can accept their recovery plan',
  NOT_ALLOWED_VIEW:
    "Only the student, their assigned advisor, the plan's creator or a coordinator can view this plan",
  NOT_ON_PROBATION: 'The student is not on probation',
  OPEN_PLAN_EXISTS:
    'The student already has an open recovery plan for this semester. Complete or cancel it before creating another',
  OPEN_PLAN_EVERY_TERM:
    'The student already has an open recovery plan for every semester a plan can be made for',
  INVALID_BODY: 'The request body must be an object',
  INVALID_TARGET_GPA: `targetGpa must be a number from ${GPA_SCALE.BEST} up to (not including) ${PROBATION_GPA_THRESHOLD}`,
  INVALID_MAX_HOURS: 'maxCreditHours must be a whole number of at least 1',
  NO_ALLOWANCE: 'No probation allowance is defined for this semester',
  OVER_ALLOWANCE: (allowance) =>
    `maxCreditHours can't be more than the probation allowance of ${allowance}`,
  COURSES_OVER_MAX: (hours, max) =>
    `The plan's courses add up to ${hours} hours, more than maxCreditHours (${max})`,
  INVALID_COURSES: 'courses must be a non-empty list of { course, isRetake, targetGrade }',
  INVALID_COURSE: 'courses: invalid course ID',
  INVALID_RETAKE: 'courses: isRetake must be true or false',
  DUPLICATE_COURSE: 'A course appears more than once in the plan',
  INVALID_NOTE: `note must be text of at most ${NOTE_MAX} characters`,
  INVALID_NAME: `The name can be at most ${NAME_MAX} characters`,
  TARGET_GRADES_MISS: (projectedGpa, target) =>
    `The plan's target grades give a projected GPA of ${projectedGpa}, worse than the target ${target}. Raise some target grades or relax the target GPA`,
  NO_CURRENT_TERM: 'There is no current term, so a plan cannot be created now',
  TERM_ENDED: 'Choose the current term or a later one',
  UNREACHABLE: (best) =>
    `The target GPA can't be reached: even the best grade in every plan course gives ${best}`,
  INVALID_GRADES: 'grades must be a non-empty list of { course, percentage }',
  INVALID_PERCENTAGE: 'A mid-term mark must be a percentage from 0 to 100',
  GRADE_NOT_IN_PLAN: 'A mid-term grade is for a course that is not in the plan',
  CANCEL_REASON_REQUIRED: `cancelReason is required (at most ${CANCEL_REASON_MAX} characters)`,
  WRONG_STATUS: (action, status) => `Can't ${action} a recovery plan that is ${status}`,
  CREATED: 'Recovery plan created',
  UPDATED: 'Recovery plan updated',
  ACCEPTED: 'Recovery plan accepted',
  GRADES_SAVED: 'Mid-term grades saved',
  CANCELLED: 'Recovery plan cancelled',
  COMPLETED: 'Recovery plan completed',
})

function idOf(value) {
  return String(value?._id ?? value)
}
const sameId = (a, b) => a != null && b != null && idOf(a) === idOf(b)

// ---- Pure rules (unit-tested) ----

// Which statuses each action is allowed from.
export const ACTION_STATUSES = Object.freeze({
  edit: [DRAFT],
  accept: [DRAFT],
  midterm: [ACTIVE],
  cancel: [DRAFT, ACTIVE],
  complete: [ACTIVE],
})
const ACTION_WORDS = Object.freeze({
  edit: 'edit',
  accept: 'accept',
  midterm: 'enter mid-term grades for',
  cancel: 'cancel',
  complete: 'complete',
})

export function statusBlockReason(action, status) {
  return ACTION_STATUSES[action]?.includes(status)
    ? null
    : MESSAGES.WRONG_STATUS(ACTION_WORDS[action] ?? action, status)
}

// Who may do what to an existing plan. Returns a message or null. Edit, mid-term
// grades, cancel and complete belong to the student's CURRENT assigned Advisor
// (student.assignedAdvisor), so a reassigned student's new Advisor takes over;
// plan.advisor stays the creator, for history.
export function actorBlockReason(action, user, plan, student) {
  const isCurrentAdvisor = user.role === ROLES.ADVISOR && sameId(user._id, student?.assignedAdvisor)
  if (action === 'view') {
    if (VIEW_ROLES.includes(user.role) || isCurrentAdvisor) return null
    if (sameId(user._id, plan.student) || sameId(user._id, plan.advisor)) return null
    return MESSAGES.NOT_ALLOWED_VIEW
  }
  if (action === 'accept') return sameId(user._id, plan.student) ? null : MESSAGES.ONLY_STUDENT
  return isCurrentAdvisor ? null : MESSAGES.ONLY_CURRENT_ADVISOR
}

// Why the user can't do an action now (who first, then status), or null. A draft's
// mid-term grades and completion wait for the student.
export function actionReason(action, user, plan, student) {
  const actor = actorBlockReason(action, user, plan, student)
  if (actor) return actor
  if (plan.status === DRAFT && ['midterm', 'complete'].includes(action)) {
    return MESSAGES.WAITING_FOR_STUDENT
  }
  return statusBlockReason(action, plan.status)
}

// Flags for the UI, so it never repeats these rules.
export function planPermissions(user, plan, student) {
  const blockedReasons = Object.fromEntries(
    Object.keys(ACTION_STATUSES).map((action) => [
      action,
      actionReason(action, user, plan, student),
    ]),
  )
  return {
    canEdit: !blockedReasons.edit,
    canAccept: !blockedReasons.accept,
    canEnterGrades: !blockedReasons.midterm,
    canCancel: !blockedReasons.cancel,
    canComplete: !blockedReasons.complete,
    blockedReasons,
  }
}

export function creatorBlockReason(user, student) {
  return user.role === ROLES.ADVISOR && sameId(user._id, student.assignedAdvisor)
    ? null
    : MESSAGES.ONLY_ASSIGNED_ADVISOR
}

export const planSemester = (student) => (student.currentSemester ?? 0) + PLAN_SEMESTER_OFFSET

export const isOnProbation = (student) =>
  getProbation(planSemester(student), student.gpa ?? null).probation === true

// notStarted until the first mid-term grade; then onTrack when projected ≤ target.
export function computeProgress({ courses, projectedGpa, targetGpa }) {
  if (!courses.some((entry) => entry.midtermGrade != null)) return NOT_STARTED
  return projectedGpa != null && projectedGpa <= targetGpa ? ON_TRACK : OFF_TRACK
}

// RECOVERY_PLAN_OFF_TRACK is sent only when progress changes to offTrack.
export const isOffTrackTransition = (previous, next) => next === OFF_TRACK && previous !== OFF_TRACK

// Plan courses → projection changes. gradeOf(entry) picks each course's grade.
export function planChanges(courses, records, gradeOf) {
  const current = new Set(records.filter((r) => r.status === CURRENT).map((r) => idOf(r.course)))
  const changes = { grades: [], add: [], drop: [], retakes: [] }
  for (const entry of courses) {
    const course = idOf(entry.course)
    const graded = { course, grade: gradeOf(entry) }
    if (entry.isRetake) changes.retakes.push(graded)
    else if (current.has(course) || !UNREGISTERED_COURSE_IS_ADDED) changes.grades.push(graded)
    else {
      changes.add.push(course)
      changes.grades.push(graded)
    }
  }
  return changes
}

const projected = (student, courses, data, gradeOf) =>
  projectFromData(student, planChanges(courses, data.records, gradeOf), data).projected.gpa

// Plan courses the projection still accepts. A course dropped, finished or passed since
// the plan was made is left out instead of blocking every mid-term save.
export function projectableCourses(student, courses, data) {
  return courses.filter((entry) => {
    try {
      projected(student, [entry], data, progressGrade)
      return true
    } catch (error) {
      if (error instanceof AppError && error.statusCode === 400) return false
      throw error
    }
  })
}

// The grade used for progress: the mid-term grade where entered, the target otherwise.
export const progressGrade = (entry) => entry.midtermGrade ?? entry.targetGrade

// A 400 that the form shows under the field it belongs to (respond's `errors` list).
const fieldError = (field, message) => new AppError(400, message, [{ field, message }])

// The projection's own 400s (course not current, retake of a passed course, ...) are
// about the plan's courses.
function asCoursesError(fn) {
  try {
    return fn()
  } catch (error) {
    if (error instanceof AppError && error.statusCode === 400 && !error.errors?.length) {
      throw fieldError('courses', error.message)
    }
    throw error
  }
}

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)

// Shape checks for create (all fields) and edit (only the fields sent).
export function parsePlanBody(body, { partial = false } = {}) {
  if (!isObject(body ?? {})) throw new AppError(400, MESSAGES.INVALID_BODY)
  const source = body ?? {}
  const result = {}
  const want = (field) => !partial || source[field] !== undefined

  if (want('targetGpa')) {
    const value = source.targetGpa
    if (
      typeof value !== 'number' ||
      !Number.isFinite(value) ||
      value < GPA_SCALE.BEST ||
      value >= PROBATION_GPA_THRESHOLD
    ) {
      throw fieldError('targetGpa', MESSAGES.INVALID_TARGET_GPA)
    }
    result.targetGpa = value
  }
  if (want('maxCreditHours')) {
    const value = source.maxCreditHours
    if (!Number.isInteger(value) || value < 1)
      throw fieldError('maxCreditHours', MESSAGES.INVALID_MAX_HOURS)
    result.maxCreditHours = value
  }
  if (want('courses')) {
    const list = source.courses
    if (!Array.isArray(list) || list.length === 0)
      throw fieldError('courses', MESSAGES.INVALID_COURSES)
    const seen = new Set()
    result.courses = list.map((entry) => {
      if (!isObject(entry)) throw fieldError('courses', MESSAGES.INVALID_COURSES)
      if (!mongoose.isObjectIdOrHexString(entry.course)) {
        throw fieldError('courses', MESSAGES.INVALID_COURSE)
      }
      const course = String(entry.course)
      if (seen.has(course)) throw fieldError('courses', MESSAGES.DUPLICATE_COURSE)
      seen.add(course)
      if (entry.isRetake !== undefined && typeof entry.isRetake !== 'boolean') {
        throw fieldError('courses', MESSAGES.INVALID_RETAKE)
      }
      return {
        course,
        isRetake: entry.isRetake ?? false,
        targetGrade: asCoursesError(() => toGrade(entry.targetGrade, 'targetGrade')),
      }
    })
  }
  if (source.name !== undefined) {
    if (typeof source.name !== 'string' || source.name.trim().length > NAME_MAX) {
      throw fieldError('name', MESSAGES.INVALID_NAME)
    }
    result.name = source.name.trim()
  }
  if (source.note !== undefined) {
    if (typeof source.note !== 'string' || source.note.length > NOTE_MAX) {
      throw fieldError('note', MESSAGES.INVALID_NOTE)
    }
    result.note = source.note.trim()
  }
  return result
}

// Rules that need the student's records: allowance, hours, course validity (from the
// projection) and reachability. Returns the projected GPA with the target grades.
export function checkPlanRules(student, plan, data) {
  const { allowance } = getAllowance(planSemester(student), student.gpa ?? null)
  if (allowance == null) throw fieldError('maxCreditHours', MESSAGES.NO_ALLOWANCE)
  if (plan.maxCreditHours > allowance)
    throw fieldError('maxCreditHours', MESSAGES.OVER_ALLOWANCE(allowance))

  const best = asCoursesError(() => projected(student, plan.courses, data, () => GPA_SCALE.BEST))
  if (COURSE_HOURS_WITHIN_MAX) {
    const byId = new Map(data.courses.map((course) => [idOf(course._id), course]))
    const hours = plan.courses.reduce((sum, e) => sum + byId.get(idOf(e.course)).creditHours, 0)
    if (hours > plan.maxCreditHours) {
      throw fieldError('courses', MESSAGES.COURSES_OVER_MAX(hours, plan.maxCreditHours))
    }
  }
  if (best == null || best > plan.targetGpa)
    throw fieldError('targetGpa', MESSAGES.UNREACHABLE(best))
  const withTargets = asCoursesError(() =>
    projected(student, plan.courses, data, (entry) => entry.targetGrade),
  )
  if (withTargets == null || withTargets > plan.targetGpa) {
    throw fieldError('courses', MESSAGES.TARGET_GRADES_MISS(withTargets, plan.targetGpa))
  }
  return withTargets
}

// Mid-term grades body → Map(courseId → grade | null). Courses must be in the plan.
export function parseMidtermGrades(body, planCourses) {
  const list = body?.grades
  if (!Array.isArray(list) || list.length === 0) throw new AppError(400, MESSAGES.INVALID_GRADES)
  const inPlan = new Set(planCourses.map((entry) => idOf(entry.course)))
  const grades = new Map()
  for (const entry of list) {
    if (!isObject(entry) || !mongoose.isObjectIdOrHexString(entry.course)) {
      throw new AppError(400, MESSAGES.INVALID_GRADES)
    }
    const course = String(entry.course)
    if (!inPlan.has(course)) throw new AppError(400, MESSAGES.GRADE_NOT_IN_PLAN)
    const clear = NULL_CLEARS_MIDTERM && entry.percentage === null
    if (clear) grades.set(course, { percentage: null, grade: null })
    else {
      const percentage = parsePercentage(entry.percentage)
      grades.set(course, { percentage, grade: percentageToGrade(percentage) })
    }
  }
  return grades
}

export function parsePercentage(value) {
  if (
    typeof value !== 'number' ||
    !Number.isFinite(value) ||
    value < MIDTERM_PERCENT_RANGE.min ||
    value > MIDTERM_PERCENT_RANGE.max
  ) {
    throw new AppError(400, MESSAGES.INVALID_PERCENTAGE)
  }
  return value
}

// 0-100 → GUC grade from MIDTERM_PERCENT_SCALE (validate with parsePercentage first).
export const percentageToGrade = (percentage) =>
  MIDTERM_PERCENT_SCALE.find((step) => percentage >= step.min).grade

// ---- Database steps ----

const PLAN_POPULATE = [
  { path: 'student', select: 'fullName studentId email major currentSemester gpa' },
  { path: 'advisor', select: 'fullName email' },
  { path: 'term', select: 'academicYear season' },
  { path: 'courses.course', select: 'code name creditHours' },
  { path: 'history.by', select: 'fullName role' },
]

async function toView(plan, user, student) {
  await plan.populate(PLAN_POPULATE)
  return { ...plan.toObject(), ...planPermissions(user, plan, student) }
}

function listBlockReason(user, student) {
  if (VIEW_ROLES.includes(user.role) || sameId(user._id, student._id)) return null
  return MESSAGES.NOT_ALLOWED_VIEW
}

// Projection data for this student plus any plan course outside the usual catalogue.
async function projectionData(student, planCourses) {
  const data = await loadProjectionData(student)
  const known = new Set(data.courses.map((course) => idOf(course._id)))
  const missing = planCourses.map((e) => idOf(e.course)).filter((id) => !known.has(id))
  if (missing.length) {
    const extra = await Course.find({ _id: { $in: missing } })
      .select('code name creditHours curriculum prerequisites')
      .lean()
    data.courses = [...data.courses, ...extra]
  }
  return data
}

export async function findPlan(planId) {
  if (!mongoose.isObjectIdOrHexString(planId)) throw new AppError(400, MESSAGES.INVALID_PLAN)
  const plan = await RecoveryPlan.findById(planId)
  if (!plan) throw new AppError(404, MESSAGES.PLAN_NOT_FOUND)
  return plan
}

// Loads the plan and its student (for the current assigned Advisor), then checks who
// (403) and status (409).
async function planFor(action, user, planId) {
  const plan = await findPlan(planId)
  const student = await findStudent(plan.student)
  const actor = actorBlockReason(action, user, plan, student)
  if (actor) throw new AppError(403, actor)
  if (action !== 'view') {
    const status = statusBlockReason(action, plan.status)
    if (status) throw new AppError(409, status)
  }
  return { plan, student }
}

// "Spring retakes (RP-0009)" when the plan has a name, otherwise "RP-0009".
const planTitle = (plan) => (plan.name ? `${plan.name} (${plan.reference})` : plan.reference)

const isOpenPlanConflict = (error) =>
  error?.code === 11000 && Boolean(error.keyPattern?.student && error.keyPattern?.term)

// POST /api/students/:id/recovery-plans. Order: student (400/404), assigned Advisor
// (403), probation (409), body and rules (400), term, open plan (409).
export async function createPlan({ user, studentId, body }) {
  const student = await findStudent(studentId)
  const creator = creatorBlockReason(user, student)
  if (creator) throw new AppError(403, creator)
  if (!isOnProbation(student)) throw new AppError(409, MESSAGES.NOT_ON_PROBATION)

  const fields = parsePlanBody(body)
  const data = await projectionData(student, fields.courses)
  const targetProjection = checkPlanRules(student, fields, data)
  const term = await planTerm(TERM_FROM_BODY_OR_CURRENT ? body?.term : undefined)
  checkTermCourses(student, term, fields.courses, data)

  // One open plan per semester: a Winter and a Spring plan can both be open.
  const open = { student: student._id, term: term._id, status: { $in: [DRAFT, ACTIVE] } }
  if (await RecoveryPlan.exists(open)) throw new AppError(409, MESSAGES.OPEN_PLAN_EXISTS)

  const plan = new RecoveryPlan({
    reference: await nextReference(REFERENCE_PREFIXES.RECOVERY_PLAN),
    student: student._id,
    advisor: user._id,
    term: term._id,
    note: '',
    ...fields,
    projectedGpa: PROJECT_TARGETS_ON_CREATE ? targetProjection : null,
  })
  plan.changeStatus(DRAFT, user, fields.note ? fields.note.slice(0, HISTORY_NOTE_MAX) : undefined)
  try {
    await plan.save()
  } catch (error) {
    if (isOpenPlanConflict(error)) throw new AppError(409, MESSAGES.OPEN_PLAN_EXISTS)
    throw error
  }
  await notify(
    student._id,
    NOTIFICATION_TYPES.RECOVERY_PLAN_CREATED,
    `Your advisor created recovery plan ${planTitle(plan)}. Review it and accept it.`,
    { link: studentPlanLink(plan) },
  )
  return toView(plan, user, student)
}

// GET /api/students/:id/recovery-plans: the student's plans, newest first.
export async function listStudentPlans({ user, studentId }) {
  const student = await findStudent(studentId)
  const reason = listBlockReason(user, student)
  if (reason) throw new AppError(403, reason)
  const plans = await RecoveryPlan.find({ student: student._id })
    .sort({ createdAt: -1 })
    .populate(PLAN_POPULATE)
  return plans.map((plan) => ({ ...plan.toObject(), ...planPermissions(user, plan, student) }))
}

// GET /api/students/:id/recovery-plans/options: what the create/edit form offers
// (current courses, retakes, addable courses, the allowance and target range) and
// whether this user can create a plan now, with the reason when not.
export async function getPlanOptions({ user, studentId }) {
  const student = await findStudent(studentId)
  const reason = listBlockReason(user, student)
  if (reason) throw new AppError(403, reason)
  const data = await loadProjectionData(student)
  const { allowance } = getAllowance(planSemester(student), student.gpa ?? null)
  // Between terms the existing plans still load; only creating is blocked.
  const term = await Term.findCurrent()
  // The terms that already have an open plan; a plan can be made for any other term.
  const openTerms = new Set(
    (
      await RecoveryPlan.find({ student: student._id, status: { $in: [DRAFT, ACTIVE] } })
        .select('term')
        .lean()
    ).map((plan) => String(plan.term)),
  )
  const terms = planTermChoices(
    await Term.find({ termEnd: { $gte: new Date() } })
      .sort({ termStart: 1 })
      .limit(PLAN_TERM_CHOICES)
      .select('academicYear season termStart')
      .lean(),
    openTerms,
  )
  const createBlockedReason =
    creatorBlockReason(user, student) ??
    (!isOnProbation(student) ? MESSAGES.NOT_ON_PROBATION : null) ??
    (!term || !terms.length ? MESSAGES.NO_CURRENT_TERM : null) ??
    (terms.every((choice) => choice.hasOpenPlan) ? MESSAGES.OPEN_PLAN_EVERY_TERM : null)
  return {
    student: {
      _id: student._id,
      gpa: student.gpa ?? null,
      currentSemester: student.currentSemester ?? null,
      onProbation: isOnProbation(student),
    },
    allowance,
    targetGpa: { min: GPA_SCALE.BEST, below: PROBATION_GPA_THRESHOLD },
    midtermScale: MIDTERM_PERCENT_SCALE,
    midtermRange: MIDTERM_PERCENT_RANGE,
    courses: buildWhatIfOptions(student, data),
    // The terms a plan can be for, earliest first; started = its classes have begun,
    // hasOpenPlan = the student already has an open plan for it (no second one).
    terms,
    canCreate: !createBlockedReason,
    createBlockedReason,
  }
}

// GET /api/students/recovery-plans/:planId
export async function getPlan({ user, planId }) {
  const { plan, student } = await planFor('view', user, planId)
  return toView(plan, user, student)
}

// The plan's term: the one given (the current or a later one), otherwise the current.
async function planTerm(termId) {
  const term = await resolveTerm(termId)
  if (term.termEnd && new Date(term.termEnd) < new Date()) {
    throw fieldError('term', MESSAGES.TERM_ENDED)
  }
  return term
}

// PATCH /api/students/recovery-plans/:planId: the Advisor edits a draft, including its
// term. Every rule of creation is checked again on the merged plan.
export async function editPlan({ user, planId, body }) {
  const { plan, student } = await planFor('edit', user, planId)
  const fields = parsePlanBody(body, { partial: true })
  const merged = {
    targetGpa: fields.targetGpa ?? plan.targetGpa,
    maxCreditHours: fields.maxCreditHours ?? plan.maxCreditHours,
    courses:
      fields.courses ??
      plan.courses.map((e) => ({
        course: idOf(e.course),
        isRetake: e.isRetake,
        targetGrade: e.targetGrade,
      })),
  }
  const data = await projectionData(student, merged.courses)
  const targetProjection = checkPlanRules(student, merged, data)
  plan.set({
    ...merged,
    ...(fields.note !== undefined && { note: fields.note }),
    ...(fields.name !== undefined && { name: fields.name }),
  })
  const term =
    TERM_FROM_BODY_OR_CURRENT && body?.term !== undefined
      ? await planTerm(body.term)
      : await Term.findById(idOf(plan.term)).lean()
  if (term) {
    checkTermCourses(student, term, merged.courses, data)
    plan.term = term._id
  }
  if (PROJECT_TARGETS_ON_CREATE) plan.projectedGpa = targetProjection
  try {
    await plan.save()
  } catch (error) {
    // Moved to a semester that already has an open plan.
    if (isOpenPlanConflict(error)) throw new AppError(409, MESSAGES.OPEN_PLAN_EXISTS)
    throw error
  }
  return toView(plan, user, student)
}

// POST /api/students/recovery-plans/:planId/accept: only the student, only a draft.
export async function acceptPlan({ user, planId }) {
  const { plan, student } = await planFor('accept', user, planId)
  plan.changeStatus(ACTIVE, user)
  plan.acceptedAt = new Date()
  await plan.save()
  await notify(
    advisorToNotify(plan, student),
    NOTIFICATION_TYPES.RECOVERY_PLAN_ACCEPTED,
    `${user.fullName ?? 'The student'} accepted recovery plan ${planTitle(plan)}.`,
    { link: advisorPlanLink(plan) },
  )
  return toView(plan, user, student)
}

// PUT /api/students/recovery-plans/:planId/midterm-grades: body { grades: [{ course,
// grade }] }. Recalculates projectedGpa and progress; notifies only on a change to
// offTrack.
export async function saveMidtermGrades({ user, planId, body, now = new Date() }) {
  const { plan, student } = await planFor('midterm', user, planId)
  const grades = parseMidtermGrades(body, plan.courses)
  for (const entry of plan.courses) {
    const id = idOf(entry.course)
    if (!grades.has(id)) continue
    const { percentage, grade } = grades.get(id)
    entry.midtermGrade = grade
    if (STORES_MIDTERM_PERCENTAGE) entry.set('midtermPercentage', percentage)
  }
  const data = await projectionData(student, plan.courses)
  const previous = plan.progress
  plan.projectedGpa = projected(
    student,
    projectableCourses(student, plan.courses, data),
    data,
    progressGrade,
  )
  plan.progress = computeProgress(plan)
  plan.lastCheckedAt = now
  await plan.save()

  if (isOffTrackTransition(previous, plan.progress)) {
    const message = `Recovery plan ${planTitle(plan)} is off track: projected GPA ${plan.projectedGpa} is worse than the target ${plan.targetGpa}.`
    await notify(plan.student, NOTIFICATION_TYPES.RECOVERY_PLAN_OFF_TRACK, message, {
      link: studentPlanLink(plan),
    })
    await notify(
      advisorToNotify(plan, student),
      NOTIFICATION_TYPES.RECOVERY_PLAN_OFF_TRACK,
      message,
      { link: advisorPlanLink(plan) },
    )
  }
  return toView(plan, user, student)
}

// POST /api/students/recovery-plans/:planId/cancel: body { cancelReason }.
export async function cancelPlan({ user, planId, body }) {
  const { plan, student } = await planFor('cancel', user, planId)
  const reason = body?.cancelReason
  if (typeof reason !== 'string' || !reason.trim() || reason.trim().length > CANCEL_REASON_MAX) {
    throw new AppError(400, MESSAGES.CANCEL_REASON_REQUIRED)
  }
  plan.cancelReason = reason.trim()
  plan.changeStatus(CANCELLED, user, plan.cancelReason)
  await plan.save()
  return toView(plan, user, student)
}

// POST /api/students/recovery-plans/:planId/complete
export async function completePlan({ user, planId }) {
  const { plan, student } = await planFor('complete', user, planId)
  plan.changeStatus(COMPLETED, user)
  plan.completedAt = new Date()
  await plan.save()
  return toView(plan, user, student)
}

// ---- Coordinator dashboard (MS3 Recovery step 3) ----

// R11: every advising student on probation by getProbation for their current
// semester and stored GPA. Each row shows their plan for the current term (the newest
// one if there are several); earlier terms' plans don't count. "none" = no plan.
export const NO_PLAN = 'none'
export const DASHBOARD_PLAN_STATUSES = Object.freeze([
  NO_PLAN,
  ...Object.values(RECOVERY_PLAN_STATUS),
])
// R12: the counters cover every student on probation, before filters; "on track" and
// "off track" count active plans only, "waiting for acceptance" counts drafts.
export const COUNTERS_IGNORE_FILTERS = true
// R13: the advisor in a row is the student's current assigned Advisor.
export const SEARCH_MAX_LENGTH = 100

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export const DASHBOARD_MESSAGES = Object.freeze({
  INVALID_STATUS: `status must be one of ${DASHBOARD_PLAN_STATUSES.join(', ')}`,
  INVALID_PROGRESS: `progress must be one of ${Object.values(RECOVERY_PLAN_PROGRESS).join(', ')}`,
  INVALID_ADVISOR: 'Invalid advisor ID',
  INVALID_SEARCH: `search must be text of at most ${SEARCH_MAX_LENGTH} characters`,
})

// ?status=&progress=&advisor=&search= → checked filters (400 on a bad value).
export function parseDashboardQuery(query = {}) {
  const one = (value) => (Array.isArray(value) ? value[0] : value)
  const status = one(query.status) || undefined
  const progress = one(query.progress) || undefined
  const advisor = one(query.advisor) || undefined
  const search = one(query.search)
  if (status !== undefined && !DASHBOARD_PLAN_STATUSES.includes(status)) {
    throw new AppError(400, DASHBOARD_MESSAGES.INVALID_STATUS)
  }
  if (progress !== undefined && !Object.values(RECOVERY_PLAN_PROGRESS).includes(progress)) {
    throw new AppError(400, DASHBOARD_MESSAGES.INVALID_PROGRESS)
  }
  if (advisor !== undefined && !mongoose.isObjectIdOrHexString(advisor)) {
    throw new AppError(400, DASHBOARD_MESSAGES.INVALID_ADVISOR)
  }
  if (search !== undefined && (typeof search !== 'string' || search.length > SEARCH_MAX_LENGTH)) {
    throw new AppError(400, DASHBOARD_MESSAGES.INVALID_SEARCH)
  }
  return { status, progress, advisor, search: search?.trim() || undefined }
}

export function dashboardRow(student, plan) {
  const advisor = student.assignedAdvisor
  return {
    student: { _id: student._id, fullName: student.fullName, studentId: student.studentId },
    advisor: advisor?._id ? { _id: advisor._id, fullName: advisor.fullName } : null,
    gpa: student.gpa ?? null,
    planId: plan?._id ?? null,
    reference: plan?.reference ?? null,
    planStatus: plan?.status ?? NO_PLAN,
    progress: plan?.progress ?? null,
    targetGpa: plan?.targetGpa ?? null,
    projectedGpa: plan?.projectedGpa ?? null,
    lastCheckedAt: plan?.lastCheckedAt ?? null,
  }
}

export function countDashboard(rows) {
  const active = rows.filter((row) => row.planStatus === ACTIVE)
  return {
    onProbation: rows.length,
    noPlan: rows.filter((row) => row.planStatus === NO_PLAN).length,
    waitingForAcceptance: rows.filter((row) => row.planStatus === DRAFT).length,
    onTrack: active.filter((row) => row.progress === ON_TRACK).length,
    offTrack: active.filter((row) => row.progress === OFF_TRACK).length,
  }
}

export function filterDashboard(rows, { status, progress, advisor, search } = {}) {
  const pattern = search ? new RegExp(escapeRegExp(search), 'i') : null
  return rows.filter(
    (row) =>
      (!status || row.planStatus === status) &&
      (!progress || row.progress === progress) &&
      (!advisor || sameId(row.advisor?._id, advisor)) &&
      (!pattern ||
        pattern.test(row.student.studentId ?? '') ||
        pattern.test(row.student.fullName ?? '')),
  )
}

// GET /api/students/recovery-plans/dashboard (Coordinator). Filters are applied here,
// on the server; the counters and the Advisor list cover everyone on probation.
export async function getDashboard({ query }) {
  const filters = parseDashboardQuery(query)
  const term = await resolveTerm()
  // The GPA condition only narrows the query; getProbation decides.
  const candidates = await User.find({
    // Only advising students have an assigned Advisor who can create a plan.
    role: ROLES.ADVISING_STUDENT,
    gpa: { $gte: PROBATION_GPA_THRESHOLD },
  })
    .select('fullName studentId role currentSemester gpa assignedAdvisor')
    .populate('assignedAdvisor', 'fullName')
    .lean()
  const students = candidates.filter((student) => isOnProbation(student))
  const plans = await RecoveryPlan.find({
    term: term._id,
    student: { $in: students.map((student) => student._id) },
  })
    .sort({ createdAt: -1 })
    .select('reference student status progress targetGpa projectedGpa lastCheckedAt')
    .lean()
  const planOf = new Map()
  for (const plan of plans)
    if (!planOf.has(idOf(plan.student))) planOf.set(idOf(plan.student), plan)

  const rows = students
    .map((student) => dashboardRow(student, planOf.get(idOf(student._id))))
    .sort((a, b) => (a.student.fullName ?? '').localeCompare(b.student.fullName ?? ''))
  const advisors = [
    ...new Map(
      rows.filter((row) => row.advisor).map((row) => [idOf(row.advisor._id), row.advisor]),
    ).values(),
  ].sort((a, b) => a.fullName.localeCompare(b.fullName))
  return {
    term: { _id: term._id, academicYear: term.academicYear, season: term.season },
    counters: countDashboard(rows),
    advisors,
    rows: filterDashboard(rows, filters),
  }
}
