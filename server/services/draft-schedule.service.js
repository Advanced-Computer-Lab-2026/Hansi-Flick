import mongoose from 'mongoose'
import { ACCOUNT_STATUS, ROLES, SCHEDULE_STATUS } from '../constants/index.js'
import { StudentSchedule, Term, User } from '../models/index.js'
import AppError from '../utils/app-error.js'
import { PREFERENCE_FIELDS, findTermPreference } from './student-workspace.service.js'
import { getWorkflowStatus } from './workflow.service.js'

// Owner: Mohy (req 62). An Advisor or Coordinator creates an open draft schedule for
// an advising student, seeing any submitted preferences (req 58) while doing so.
// Layal's schedule builder (reqs 71-74, 79-82) and Goda's slot assignment (75-78)
// continue from this same StudentSchedule document. Workflow status is never set
// here; getWorkflowStatus() derives it from the draft (req 59).

// Assumptions (Mohy, pending TA). Each rule is one constant so a TA ruling is a
// one-line change.
// B10: only the student's assigned Advisor, or any Coordinator, may create the draft.
export const ONLY_ASSIGNED_ADVISOR = true
// B9: no draft for a term whose end date has passed.
export const BLOCK_ENDED_TERM = true
// B8: the req 50 advising list shows deactivated students, so they may get a draft.
export const ALLOW_DEACTIVATED_STUDENT = true
// B4: the sheet doesn't say the advising deadline blocks draft creation.
export const BLOCK_AFTER_ADVISING_DEADLINE = false
// B3: an open draft is the model's draft status with no courses (mandatory courses are req 63).
export const DRAFT_STATUS = SCHEDULE_STATUS.DRAFT
export const initialEntries = () => []
// Req 62 names Advisor / Coordinator; the route also rejects every other role (B6).
export const CREATOR_ROLES = Object.freeze([ROLES.ADVISOR, ROLES.COORDINATOR])

export const MESSAGES = Object.freeze({
  INVALID_STUDENT: 'Invalid student ID',
  // B2: a normal student gets the same 404 as reqs 58 and 61.
  STUDENT_NOT_FOUND: 'Advising student not found',
  INVALID_TERM: 'Invalid term ID',
  TERM_NOT_FOUND: 'Term not found',
  NO_TERM: 'No academic term is configured',
  TERM_ENDED: "This term has ended, so a draft schedule can't be created for it",
  ADVISING_DEADLINE_PASSED:
    "The advising deadline for this term has passed, so a draft schedule can't be created",
  NOT_ASSIGNED_ADVISOR:
    "Only the student's assigned Advisor or a Coordinator can create this draft",
  NO_ASSIGNED_ADVISOR:
    'This student has no assigned Advisor, so only a Coordinator can create this draft',
  ROLE_NOT_ALLOWED: 'Only an Advisor or a Coordinator can create a draft schedule',
  STUDENT_DEACTIVATED: "This student's account is deactivated, so a draft can't be created",
  // B1: one schedule per student per term, whatever its status.
  ALREADY_EXISTS: 'This student already has a schedule for this term',
  CREATED: 'Draft schedule created',
})

const STUDENT_FIELDS = 'fullName studentId role assignedAdvisor accountStatus'
const SCHEDULE_FIELDS =
  'student term status entries version createdBy createdAt updatedAt reopenedAt reopenReason'

// IDs may arrive as ObjectIds (documents) or strings (JWT, params); compare as strings.
const sameId = (a, b) => a != null && b != null && String(a) === String(b)

// ---- Pure checks (unit-tested without a database) ----

// Why the user may not create a draft for this student, or null when they may.
export function creationBlockReason(user, student) {
  if (!CREATOR_ROLES.includes(user?.role)) return MESSAGES.ROLE_NOT_ALLOWED
  if (!ALLOW_DEACTIVATED_STUDENT && student.accountStatus === ACCOUNT_STATUS.INACTIVE) {
    return MESSAGES.STUDENT_DEACTIVATED
  }
  if (user.role === ROLES.COORDINATOR || !ONLY_ASSIGNED_ADVISOR) return null
  if (!student.assignedAdvisor) return MESSAGES.NO_ASSIGNED_ADVISOR
  // assignedAdvisor may be populated ({ _id }) or a bare ID.
  const advisorId = student.assignedAdvisor._id ?? student.assignedAdvisor
  return sameId(advisorId, user._id) ? null : MESSAGES.NOT_ASSIGNED_ADVISOR
}

// A term with no end date is not treated as ended.
export function isTermEnded(term, now = new Date()) {
  if (!term?.termEnd) return false
  const end = new Date(term.termEnd)
  return !Number.isNaN(end.getTime()) && end < now
}

// Why a draft can't be created in this term (not who is asking), or null.
export function termBlockReason(term, now = new Date()) {
  if (BLOCK_ENDED_TERM && isTermEnded(term, now)) return MESSAGES.TERM_ENDED
  if (BLOCK_AFTER_ADVISING_DEADLINE && term?.advisingDeadline) {
    if (new Date(term.advisingDeadline) < now) return MESSAGES.ADVISING_DEADLINE_PASSED
  }
  return null
}

export const isDuplicateKeyError = (error) => error?.code === 11000

// ---- Response shapes: allow-listed fields only (no email, hash or token) ----

export function toStudentSummary(student) {
  return {
    _id: student._id,
    fullName: student.fullName,
    studentId: student.studentId,
    accountStatus: student.accountStatus,
  }
}

export function toTermSummary(term) {
  return {
    _id: term._id,
    academicYear: term.academicYear,
    season: term.season,
    termStart: term.termStart ?? null,
    termEnd: term.termEnd ?? null,
  }
}

function toPersonSummary(person) {
  if (!person) return null
  if (!person.fullName) return { _id: person._id ?? person }
  return { _id: person._id, fullName: person.fullName, role: person.role }
}

export function toScheduleSummary(schedule) {
  if (!schedule) return null
  return {
    _id: schedule._id,
    student: schedule.student?._id ?? schedule.student,
    term: schedule.term?._id ?? schedule.term,
    status: schedule.status,
    entries: schedule.entries ?? [],
    version: schedule.version,
    createdBy: toPersonSummary(schedule.createdBy),
    createdAt: schedule.createdAt ?? null,
    updatedAt: schedule.updatedAt ?? null,
    // A reopened schedule is back in draft with reopenedAt set (req 82); shown as
    // "Draft (reopened)" with its date and reason. Read-only here.
    reopenedAt: schedule.reopenedAt ?? null,
    reopenReason: schedule.reopenReason ?? null,
  }
}

// B5: the latest preferences in priority order, or an explicit "none submitted".
export function toPreferenceResult(preference) {
  if (!preference) return { preference: null, preferencesSubmitted: false }
  const fields = Object.fromEntries(
    PREFERENCE_FIELDS.split(' ')
      .filter((field) => preference[field] !== undefined)
      .map((field) => [field, preference[field]]),
  )
  return {
    preference: { ...fields, priorities: [...(preference.priorities ?? [])] },
    preferencesSubmitted: true,
  }
}

// ---- Database steps ----

export async function findAdvisingStudent(id) {
  if (!mongoose.isObjectIdOrHexString(id)) throw new AppError(400, MESSAGES.INVALID_STUDENT)
  const student = await User.findById(id).select(STUDENT_FIELDS).lean()
  if (!student || student.role !== ROLES.ADVISING_STUDENT) {
    throw new AppError(404, MESSAGES.STUDENT_NOT_FOUND)
  }
  return student
}

// B7: the term in the request, otherwise the current term (same rule as req 58).
export async function resolveTerm(termId) {
  if (termId !== undefined && termId !== null && termId !== '') {
    if (!mongoose.isObjectIdOrHexString(termId)) throw new AppError(400, MESSAGES.INVALID_TERM)
    const term = await Term.findById(termId).lean()
    if (!term) throw new AppError(404, MESSAGES.TERM_NOT_FOUND)
    return term
  }
  const current = await Term.findCurrent()
  if (!current) throw new AppError(404, MESSAGES.NO_TERM)
  return typeof current.toObject === 'function' ? current.toObject() : current
}

function findSchedule(studentId, termId) {
  return StudentSchedule.findOne({ student: studentId, term: termId })
    .select(SCHEDULE_FIELDS)
    .populate('createdBy', 'fullName role')
    .lean()
}

// POST: creates the draft. Order: student (400/404), access (403), term (400/404/400),
// existing schedule (409), then create. The unique { student, term } index makes a
// second simultaneous request fail with 11000, reported as the same 409.
export async function createDraftSchedule({ user, studentId, termId, now = new Date() }) {
  const student = await findAdvisingStudent(studentId)
  const accessReason = creationBlockReason(user, student)
  if (accessReason) throw new AppError(403, accessReason)

  const term = await resolveTerm(termId)
  const termReason = termBlockReason(term, now)
  if (termReason) throw new AppError(400, termReason)

  const existing = await StudentSchedule.findOne({ student: student._id, term: term._id })
    .select('status')
    .lean()
  if (existing) {
    throw new AppError(409, MESSAGES.ALREADY_EXISTS, [
      { field: 'term', message: `Existing schedule status: ${existing.status}` },
    ])
  }

  try {
    await StudentSchedule.create({
      student: student._id,
      term: term._id,
      status: DRAFT_STATUS,
      entries: initialEntries(),
      createdBy: user._id,
    })
  } catch (error) {
    if (isDuplicateKeyError(error)) throw new AppError(409, MESSAGES.ALREADY_EXISTS)
    throw error
  }

  const [schedule, preference] = await Promise.all([
    findSchedule(student._id, term._id),
    findTermPreference(student._id, term._id),
  ])
  const workflow = await getWorkflowStatus(student, schedule)
  return {
    student: toStudentSummary(student),
    term: toTermSummary(term),
    schedule: toScheduleSummary(schedule),
    ...toPreferenceResult(preference),
    workflow: { status: workflow.status, blockingStep: workflow.blockingStep },
  }
}

// GET: the student's schedule for the term (or null), their preferences, and whether
// this user may create a draft now (with the reason when not). Viewing is not limited
// to the assigned Advisor; reqs 50-53 and 58 let any Advisor or Coordinator view.
export async function getDraftSchedule({ user, studentId, termId, now = new Date() }) {
  const student = await findAdvisingStudent(studentId)
  const term = await resolveTerm(termId)
  const [schedule, preference] = await Promise.all([
    findSchedule(student._id, term._id),
    findTermPreference(student._id, term._id),
  ])
  const reason =
    creationBlockReason(user, student) ??
    termBlockReason(term, now) ??
    (schedule ? MESSAGES.ALREADY_EXISTS : null)
  return {
    student: toStudentSummary(student),
    term: toTermSummary(term),
    schedule: toScheduleSummary(schedule),
    ...toPreferenceResult(preference),
    canCreate: { allowed: reason === null, reason },
  }
}
