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
} from '../constants/index.js'
import { Course, RecoveryPlan } from '../models/index.js'
import AppError from '../utils/app-error.js'
import { nextReference } from '../utils/next-reference.js'
import {
  accessBlockReason,
  findStudent,
  loadProjectionData,
  projectFromData,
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
// R6: who may view a plan: the student, the plan's Advisor and Coordinators.
export const VIEW_ROLES = Object.freeze([ROLES.COORDINATOR])
// R7: every notification links to the plan.
export const planLink = (plan) => `/recovery-plans/${plan._id}`
// R8: the term is the one in the body (`term`), otherwise the current term.
export const TERM_FROM_BODY_OR_CURRENT = true
// R9: "accepted" and "off track" go to the student's current assigned Advisor; only a
// student with no assigned Advisor falls back to the plan's creator.
export const advisorToNotify = (plan, student) => student?.assignedAdvisor ?? plan.advisor

const { DRAFT, ACTIVE, COMPLETED, CANCELLED } = RECOVERY_PLAN_STATUS
const { NOT_STARTED, ON_TRACK, OFF_TRACK } = RECOVERY_PLAN_PROGRESS
const { CURRENT } = COURSE_RECORD_STATUS
const NOTE_MAX = 2000
const CANCEL_REASON_MAX = 500

export const MESSAGES = Object.freeze({
  INVALID_PLAN: 'Invalid recovery plan ID',
  PLAN_NOT_FOUND: 'Recovery plan not found',
  ONLY_ASSIGNED_ADVISOR: "Only the student's assigned advisor can create a recovery plan",
  ONLY_CURRENT_ADVISOR: "Only the student's assigned advisor can change this recovery plan",
  ONLY_STUDENT: 'Only the student can accept their recovery plan',
  NOT_ALLOWED_VIEW:
    "Only the student, their assigned advisor, the plan's creator or a coordinator can view this plan",
  NOT_ON_PROBATION: 'The student is not on probation',
  OPEN_PLAN_EXISTS: 'The student already has an open recovery plan this term',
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
  UNREACHABLE: (best) =>
    `The target GPA can't be reached: even the best grade in every plan course gives ${best}`,
  INVALID_GRADES: 'grades must be a non-empty list of { course, grade }',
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

const idOf = (value) => String(value?._id ?? value)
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

// The grade used for progress: the mid-term grade where entered, the target otherwise.
export const progressGrade = (entry) => entry.midtermGrade ?? entry.targetGrade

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
      throw new AppError(400, MESSAGES.INVALID_TARGET_GPA)
    }
    result.targetGpa = value
  }
  if (want('maxCreditHours')) {
    const value = source.maxCreditHours
    if (!Number.isInteger(value) || value < 1) throw new AppError(400, MESSAGES.INVALID_MAX_HOURS)
    result.maxCreditHours = value
  }
  if (want('courses')) {
    const list = source.courses
    if (!Array.isArray(list) || list.length === 0) throw new AppError(400, MESSAGES.INVALID_COURSES)
    const seen = new Set()
    result.courses = list.map((entry) => {
      if (!isObject(entry)) throw new AppError(400, MESSAGES.INVALID_COURSES)
      if (!mongoose.isObjectIdOrHexString(entry.course)) {
        throw new AppError(400, MESSAGES.INVALID_COURSE)
      }
      const course = String(entry.course)
      if (seen.has(course)) throw new AppError(400, MESSAGES.DUPLICATE_COURSE)
      seen.add(course)
      if (entry.isRetake !== undefined && typeof entry.isRetake !== 'boolean') {
        throw new AppError(400, MESSAGES.INVALID_RETAKE)
      }
      return {
        course,
        isRetake: entry.isRetake ?? false,
        targetGrade: toGrade(entry.targetGrade, 'targetGrade'),
      }
    })
  }
  if (source.note !== undefined) {
    if (typeof source.note !== 'string' || source.note.length > NOTE_MAX) {
      throw new AppError(400, MESSAGES.INVALID_NOTE)
    }
    result.note = source.note.trim()
  }
  return result
}

// Rules that need the student's records: allowance, hours, course validity (from the
// projection) and reachability. Returns the projected GPA with the target grades.
export function checkPlanRules(student, plan, data) {
  const { allowance } = getAllowance(planSemester(student), student.gpa ?? null)
  if (allowance == null) throw new AppError(400, MESSAGES.NO_ALLOWANCE)
  if (plan.maxCreditHours > allowance) throw new AppError(400, MESSAGES.OVER_ALLOWANCE(allowance))

  const best = projected(student, plan.courses, data, () => GPA_SCALE.BEST)
  if (COURSE_HOURS_WITHIN_MAX) {
    const byId = new Map(data.courses.map((course) => [idOf(course._id), course]))
    const hours = plan.courses.reduce((sum, e) => sum + byId.get(idOf(e.course)).creditHours, 0)
    if (hours > plan.maxCreditHours) {
      throw new AppError(400, MESSAGES.COURSES_OVER_MAX(hours, plan.maxCreditHours))
    }
  }
  if (best == null || best > plan.targetGpa) throw new AppError(400, MESSAGES.UNREACHABLE(best))
  return projected(student, plan.courses, data, (entry) => entry.targetGrade)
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
    const clear = NULL_CLEARS_MIDTERM && entry.grade === null
    grades.set(course, clear ? null : toGrade(entry.grade, 'grade'))
  }
  return grades
}

// ---- Database steps ----

const PLAN_POPULATE = [
  { path: 'student', select: 'fullName studentId email major currentSemester gpa' },
  { path: 'advisor', select: 'fullName email' },
  { path: 'term', select: 'academicYear season' },
  { path: 'courses.course', select: 'code name creditHours' },
  { path: 'history.by', select: 'fullName role' },
]

async function toView(plan) {
  await plan.populate(PLAN_POPULATE)
  return plan.toObject()
}

// Projection data for this student plus any plan course outside the usual catalogue.
async function projectionData(student, planCourses) {
  const data = await loadProjectionData(student)
  const known = new Set(data.courses.map((course) => idOf(course._id)))
  const missing = planCourses.map((e) => idOf(e.course)).filter((id) => !known.has(id))
  if (missing.length) {
    const extra = await Course.find({ _id: { $in: missing } })
      .select('code name creditHours curriculum')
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
  const term = await resolveTerm(TERM_FROM_BODY_OR_CURRENT ? body?.term : undefined)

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
  plan.changeStatus(DRAFT, user, fields.note || undefined)
  try {
    await plan.save()
  } catch (error) {
    if (isOpenPlanConflict(error)) throw new AppError(409, MESSAGES.OPEN_PLAN_EXISTS)
    throw error
  }
  await notify(
    student._id,
    NOTIFICATION_TYPES.RECOVERY_PLAN_CREATED,
    `Your advisor created recovery plan ${plan.reference}. Review it and accept it.`,
    { link: planLink(plan) },
  )
  return toView(plan)
}

// GET /api/students/:id/recovery-plans: the student's plans, newest first.
export async function listStudentPlans({ user, studentId }) {
  const student = await findStudent(studentId)
  const reason = accessBlockReason(user, student)
  if (reason) throw new AppError(403, MESSAGES.NOT_ALLOWED_VIEW)
  const plans = await RecoveryPlan.find({ student: student._id })
    .sort({ createdAt: -1 })
    .populate(PLAN_POPULATE)
  return plans.map((plan) => plan.toObject())
}

// GET /api/students/recovery-plans/:planId
export async function getPlan({ user, planId }) {
  const { plan } = await planFor('view', user, planId)
  return toView(plan)
}

// PATCH /api/students/recovery-plans/:planId: the Advisor edits a draft. Every rule
// of creation is checked again on the merged plan.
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
  plan.set({ ...merged, ...(fields.note !== undefined && { note: fields.note }) })
  if (PROJECT_TARGETS_ON_CREATE) plan.projectedGpa = targetProjection
  await plan.save()
  return toView(plan)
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
    `${user.fullName ?? 'The student'} accepted recovery plan ${plan.reference}.`,
    { link: planLink(plan) },
  )
  return toView(plan)
}

// PUT /api/students/recovery-plans/:planId/midterm-grades: body { grades: [{ course,
// grade }] }. Recalculates projectedGpa and progress; notifies only on a change to
// offTrack.
export async function saveMidtermGrades({ user, planId, body, now = new Date() }) {
  const { plan, student } = await planFor('midterm', user, planId)
  const grades = parseMidtermGrades(body, plan.courses)
  for (const entry of plan.courses) {
    const id = idOf(entry.course)
    if (grades.has(id)) entry.midtermGrade = grades.get(id)
  }
  const data = await projectionData(student, plan.courses)
  const previous = plan.progress
  plan.projectedGpa = projected(student, plan.courses, data, progressGrade)
  plan.progress = computeProgress(plan)
  plan.lastCheckedAt = now
  await plan.save()

  if (isOffTrackTransition(previous, plan.progress)) {
    const message = `Recovery plan ${plan.reference} is off track: projected GPA ${plan.projectedGpa} is worse than the target ${plan.targetGpa}.`
    for (const recipient of [plan.student, advisorToNotify(plan, student)]) {
      await notify(recipient, NOTIFICATION_TYPES.RECOVERY_PLAN_OFF_TRACK, message, {
        link: planLink(plan),
      })
    }
  }
  return toView(plan)
}

// POST /api/students/recovery-plans/:planId/cancel: body { cancelReason }.
export async function cancelPlan({ user, planId, body }) {
  const { plan } = await planFor('cancel', user, planId)
  const reason = body?.cancelReason
  if (typeof reason !== 'string' || !reason.trim() || reason.trim().length > CANCEL_REASON_MAX) {
    throw new AppError(400, MESSAGES.CANCEL_REASON_REQUIRED)
  }
  plan.cancelReason = reason.trim()
  plan.changeStatus(CANCELLED, user, plan.cancelReason)
  await plan.save()
  return toView(plan)
}

// POST /api/students/recovery-plans/:planId/complete
export async function completePlan({ user, planId }) {
  const { plan } = await planFor('complete', user, planId)
  plan.changeStatus(COMPLETED, user)
  plan.completedAt = new Date()
  await plan.save()
  return toView(plan)
}
