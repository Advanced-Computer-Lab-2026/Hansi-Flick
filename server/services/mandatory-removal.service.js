import mongoose from 'mongoose'
import {
  ACCOUNT_STATUS,
  COURSE_RECORD_STATUS,
  MANDATORY_REMOVAL_REASONS,
  MANDATORY_REMOVAL_REASON_LABELS,
  NOTIFICATION_TYPES,
  RECORD_SEASONS,
  REQUEST_DECISION,
  ROLES,
} from '../constants/index.js'
import { AcademicRecord, MandatoryRemovalRequest, User } from '../models/index.js'
// Req 66 (Mohy)
import { Course } from '../models/index.js'
// End Req 66 (Mohy)
// Req 69 (Mohy)
import { Slot, StudentSchedule } from '../models/index.js'
import { EDITABLE as EDITABLE_SCHEDULE_STATUSES } from './mandatory-courses.service.js'
// End Req 69 (Mohy)
import AppError from '../utils/app-error.js'
import { findAdvisingStudent } from './draft-schedule.service.js'
import { getMandatoryCourses } from './mandatory-courses.service.js'
import { notify } from './notification.service.js'

// Owner: Mohy (req 64). An Advisor asks a Coordinator to remove a course from an
// advising student's mandatory list (req 61/63 candidates) and gives the reason. The
// Coordinator decides later (req 69). Validity rules come from the sheet's row 64.

const { FAILED } = COURSE_RECORD_STATUS
const { MAKEUP_ELIGIBILITY, COMPLETED_OVER_157_HOURS, RESTRICTED_PAIR } = MANDATORY_REMOVAL_REASONS

// ---- Rules from the sheet ----

// Deferral: completed hours must be MORE than this (157 is rejected, 158 accepted).
export const DEFERRAL_HOURS_THRESHOLD = 157
// A second makeup needs one or two failed courses.
export const SECOND_MAKEUP_FAILED_RANGE = Object.freeze({ min: 1, max: 2 })

// ---- Assumptions (Mohy, pending TA): one constant each ----

// E1: only the student's assigned Advisor submits (same idea as req 62 B10).
export const ONLY_ASSIGNED_ADVISOR_SUBMITS = true
// E2: makeups apply to failed courses only (an unattended course has no exam to make up).
export const MAKEUP_STATUSES = Object.freeze([FAILED])
// E3: the makeup round already used is read from the course's latest attempt: latest
// academic year, then this season order. A regular-season failure → 1st makeup is
// next; a failed 1st makeup → 2nd makeup is next; a 2nd makeup → none left.
export const ATTEMPT_ORDER = Object.freeze([
  RECORD_SEASONS.WINTER,
  RECORD_SEASONS.SPRING,
  RECORD_SEASONS.SUMMER,
  RECORD_SEASONS.FIRST_MAKEUP,
  RECORD_SEASONS.SECOND_MAKEUP,
])
// E4: "failed courses" for the 2nd makeup = the student's unresolved failed courses
// (req 61 candidates with a failed attempt), the course itself included.
// E5: the sheet doesn't list the restricted pairs. Default: a CS, Math or Physics course
// and its direct prerequisite in the catalogue.
export const RESTRICTED_PAIRS = Object.freeze([
  ['MATH 103', 'MATH 203'],
  ['MATH 203', 'MATH 301'],
  ['PHYS 101', 'PHYS 202'],
  ['CSEN 102', 'CSEN 202'],
  ['CSEN 202', 'CSEN 403'],
  ['CSEN 202', 'CSEN 502'],
  ['CSEN 301', 'CSEN 602'],
])
// E6: the partner course "would be taken in the same term" when it is another open
// mandatory candidate (no approved removal) or already in the term's draft schedule.
// E7: a duplicate is a pending request for the same student and course in any term.
export const DUPLICATE_STATUSES = Object.freeze([REQUEST_DECISION.PENDING])
// E8: a course whose removal is already approved for this term can't be requested again.
export const APPROVED_IS_FINAL = true
// E9: every active Coordinator is notified (req 120) with ACTION_REQUIRED, linking to
// the Coordinator's removal-request list (req 65).
export const NOTIFY_TYPE = NOTIFICATION_TYPES.ACTION_REQUIRED
// Req 68 (Mohy): the link opens this request's details on the list page.
export const notifyLink = (request) => `/mandatory-removal-requests?request=${request._id}`
// End Req 68 (Mohy)

export const EXPLANATION_MAX = 1000

export const MESSAGES = Object.freeze({
  INVALID_BODY: 'Send the course, reason and explanation',
  INVALID_COURSE: 'Invalid course ID',
  INVALID_REASON: 'Choose one of the listed reasons',
  EXPLANATION_REQUIRED: 'Explain why this course should be removed',
  EXPLANATION_TOO_LONG: `Keep the explanation to ${EXPLANATION_MAX} characters`,
  INVALID_TERM: 'Invalid term ID',
  ROLE_NOT_ALLOWED: 'Only an Advisor can request a mandatory-course removal',
  NOT_ASSIGNED_ADVISOR: "Only the student's assigned Advisor can request this removal",
  NO_ASSIGNED_ADVISOR: 'This student has no assigned Advisor, so no removal can be requested',
  NOT_CANDIDATE: 'This course is not mandatory for this student',
  ALREADY_APPROVED: (code) => `The removal of ${code} is already approved for this term`,
  DUPLICATE: (code) => `A removal request for ${code} is already pending`,
  MAKEUP_UNATTENDED: (code) =>
    `${code} is unattended, not failed, so makeup eligibility doesn't apply`,
  MAKEUP_NONE_LEFT: (code) => `Both makeups of ${code} are already used`,
  SECOND_MAKEUP_FAILED_COUNT: (code, count) =>
    `A second makeup of ${code} needs one or two failed courses; this student has ${count}`,
  HOURS_NOT_ENOUGH: (hours) =>
    `Deferral needs more than ${DEFERRAL_HOURS_THRESHOLD} completed hours; this student has ${hours}`,
  NO_RESTRICTED_PAIR: (code) =>
    `${code} doesn't form a restricted CS, Math or Physics pair with another course this term`,
  SUBMITTED: 'Removal request submitted',
  NOTIFICATION: (code, student) =>
    `Mandatory-course removal requested: ${code} for ${student.fullName} (${student.studentId})`,
})

const idOf = (value) => String(value?._id ?? value)

// ---- Pure functions (unit-tested without a database) ----

// The request body. Throws 400 with field errors.
export function parseRemovalBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new AppError(400, MESSAGES.INVALID_BODY)
  }
  const errors = []
  const { course, reason, term } = body
  if (typeof course !== 'string' || !mongoose.isObjectIdOrHexString(course)) {
    errors.push({ field: 'course', message: MESSAGES.INVALID_COURSE })
  }
  if (!Object.values(MANDATORY_REMOVAL_REASONS).includes(reason)) {
    errors.push({ field: 'reason', message: MESSAGES.INVALID_REASON })
  }
  const explanation = typeof body.explanation === 'string' ? body.explanation.trim() : ''
  if (!explanation) errors.push({ field: 'explanation', message: MESSAGES.EXPLANATION_REQUIRED })
  else if (explanation.length > EXPLANATION_MAX) {
    errors.push({ field: 'explanation', message: MESSAGES.EXPLANATION_TOO_LONG })
  }
  if (term !== undefined && term !== null && term !== '' && typeof term !== 'string') {
    errors.push({ field: 'term', message: MESSAGES.INVALID_TERM })
  }
  if (errors.length) throw new AppError(400, errors[0].message, errors)
  return { courseId: course, reason, explanation, termId: term || undefined }
}

// Why this user may not submit for this student, or null (E1).
export function submitBlockReason(user, student) {
  if (user?.role !== ROLES.ADVISOR) return MESSAGES.ROLE_NOT_ALLOWED
  if (!ONLY_ASSIGNED_ADVISOR_SUBMITS) return null
  if (!student.assignedAdvisor) return MESSAGES.NO_ASSIGNED_ADVISOR
  return idOf(student.assignedAdvisor) === idOf(user._id) ? null : MESSAGES.NOT_ASSIGNED_ADVISOR
}

// The latest attempt of one course (E3), or null.
export function latestAttempt(attempts) {
  const rank = (a) => ATTEMPT_ORDER.indexOf(a.season)
  return (
    [...attempts].sort(
      (a, b) => b.academicYear.localeCompare(a.academicYear) || rank(b) - rank(a),
    )[0] ?? null
  )
}

// Makeup eligibility. `attempts` are this course's records; `failedCount` the student's
// unresolved failed courses (E4). Returns null when valid, or the reason it isn't.
export function makeupProblem({ code, attempts, failedCount }) {
  const latest = latestAttempt(attempts)
  if (!latest || !MAKEUP_STATUSES.includes(latest.status)) return MESSAGES.MAKEUP_UNATTENDED(code)
  if (latest.season === RECORD_SEASONS.SECOND_MAKEUP) return MESSAGES.MAKEUP_NONE_LEFT(code)
  if (latest.season !== RECORD_SEASONS.FIRST_MAKEUP) return null // everyone gets a 1st makeup
  const { min, max } = SECOND_MAKEUP_FAILED_RANGE
  return failedCount >= min && failedCount <= max
    ? null
    : MESSAGES.SECOND_MAKEUP_FAILED_COUNT(code, failedCount)
}

export function hoursProblem(completedHours) {
  const hours = completedHours ?? 0
  return hours > DEFERRAL_HOURS_THRESHOLD ? null : MESSAGES.HOURS_NOT_ENOUGH(hours)
}

// Codes paired with `code` in RESTRICTED_PAIRS.
export function restrictedPartners(code) {
  return RESTRICTED_PAIRS.filter((pair) => pair.includes(code)).map(([a, b]) =>
    a === code ? b : a,
  )
}

// E6: `takenCodes` are the other courses the student would take this term.
export function pairProblem({ code, takenCodes }) {
  const taken = new Set(takenCodes)
  return restrictedPartners(code).some((partner) => taken.has(partner))
    ? null
    : MESSAGES.NO_RESTRICTED_PAIR(code)
}

// ---- Database steps ----

const REQUEST_FIELDS = 'course term reason explanation status responseNote createdAt decidedAt'

function toRequestSummary(request) {
  return {
    _id: request._id,
    course: request.course
      ? { _id: request.course._id, code: request.course.code, name: request.course.name ?? null }
      : null,
    term: request.term ?? null,
    reason: request.reason,
    reasonLabel: MANDATORY_REMOVAL_REASON_LABELS[request.reason] ?? request.reason,
    explanation: request.explanation,
    status: request.status,
    responseNote: request.responseNote ?? null,
    createdAt: request.createdAt,
    decidedAt: request.decidedAt ?? null,
  }
}

function findRequests(studentId) {
  return MandatoryRemovalRequest.find({ student: studentId })
    .select(REQUEST_FIELDS)
    .populate('course', 'code name')
    .sort({ createdAt: -1 })
    .lean()
}

// GET: the mandatory candidates (req 63 service), this student's requests, and whether
// this user may submit.
export async function getRemovalOverview({ user, studentId, termId }) {
  const student = await findAdvisingStudent(studentId)
  const mandatory = await getMandatoryCourses({ user, studentId: student._id, termId })
  const requests = await findRequests(student._id)
  const pendingCourses = new Set(
    requests.filter((r) => DUPLICATE_STATUSES.includes(r.status)).map((r) => idOf(r.course)),
  )
  const reason = submitBlockReason(user, student)
  return {
    student: mandatory.student,
    term: mandatory.term,
    candidates: mandatory.candidates.map((candidate) => ({
      course: candidate.course,
      reasons: candidate.reasons,
      removalStatus: candidate.removalStatus,
      pending: pendingCourses.has(idOf(candidate.course)),
      canRequest: !candidate.removed && !pendingCourses.has(idOf(candidate.course)),
    })),
    requests: requests.map(toRequestSummary),
    canSubmit: { allowed: reason === null, reason },
    reasons: Object.values(MANDATORY_REMOVAL_REASONS).map((value) => ({
      value,
      label: MANDATORY_REMOVAL_REASON_LABELS[value],
    })),
  }
}

// Why the chosen reason doesn't hold for this student and course, or null.
async function reasonProblem({ reason, student, candidate, candidates, schedule }) {
  const code = candidate.course.code
  if (reason === MAKEUP_ELIGIBILITY) {
    const attempts = await AcademicRecord.find({
      student: student._id,
      course: candidate.course._id,
    })
      .select('academicYear season status')
      .lean()
    const failedCount = candidates.filter((c) => c.reasons.includes(FAILED)).length
    return makeupProblem({ code, attempts, failedCount })
  }
  if (reason === COMPLETED_OVER_157_HOURS) {
    const { completedHours } = await User.findById(student._id).select('completedHours').lean()
    return hoursProblem(completedHours)
  }
  if (reason !== RESTRICTED_PAIR) throw new AppError(400, MESSAGES.INVALID_REASON)
  const takenCodes = [
    ...candidates.filter((c) => !c.removed && idOf(c.course) !== idOf(candidate.course)),
    ...(schedule?.entries ?? []),
  ].map((item) => item.course.code)
  return pairProblem({ code, takenCodes })
}

// POST. Order: body (400), student (400/404), access (403), term (400/404), course is
// a candidate (400), approved removal (409), duplicate pending (409), reason rule
// (400), then create and notify.
export async function submitRemovalRequest({ user, studentId, body }) {
  const { courseId, reason, explanation, termId } = parseRemovalBody(body)
  const student = await findAdvisingStudent(studentId)
  const blocked = submitBlockReason(user, student)
  if (blocked) throw new AppError(403, blocked)

  const mandatory = await getMandatoryCourses({ user, studentId: student._id, termId })
  const candidate = mandatory.candidates.find((c) => idOf(c.course) === courseId.toLowerCase())
  if (!candidate) {
    throw new AppError(400, MESSAGES.NOT_CANDIDATE, [
      { field: 'course', message: MESSAGES.NOT_CANDIDATE },
    ])
  }
  const code = candidate.course.code
  if (APPROVED_IS_FINAL && candidate.removed)
    throw new AppError(409, MESSAGES.ALREADY_APPROVED(code))
  const duplicate = await MandatoryRemovalRequest.exists({
    student: student._id,
    course: candidate.course._id,
    status: { $in: DUPLICATE_STATUSES },
  })
  if (duplicate) throw new AppError(409, MESSAGES.DUPLICATE(code))

  const problem = await reasonProblem({
    reason,
    student,
    candidate,
    candidates: mandatory.candidates,
    schedule: mandatory.schedule,
  })
  if (problem) throw new AppError(400, problem, [{ field: 'reason', message: problem }])

  const request = new MandatoryRemovalRequest({
    student: student._id,
    course: candidate.course._id,
    term: mandatory.term._id,
    requestedBy: user._id,
    reason,
    explanation,
  })
  request.changeStatus(REQUEST_DECISION.PENDING, user, explanation)
  await request.save()

  const coordinators = await User.find({
    role: ROLES.COORDINATOR,
    accountStatus: ACCOUNT_STATUS.ACTIVE,
  })
    .select('_id')
    .lean()
  const message = MESSAGES.NOTIFICATION(code, student)
  for (const coordinator of coordinators) {
    await notify(coordinator, NOTIFY_TYPE, message, { link: notifyLink(request) })
  }

  await request.populate('course', 'code name')
  return toRequestSummary(request.toObject())
}

// Req 65 (Mohy)
// The Coordinator's list of every removal request, newest first. The query parameters
// reqs 66 and 67 need are read here already; buildListMatch is where they apply them.

// F1: the list is capped so one response stays small; the page sorts and pages locally.
export const LIST_LIMIT = 500
export const LIST_PARAMS = Object.freeze(['search', 'advisor', 'status', 'from', 'to'])
export const LIST_MESSAGES = Object.freeze({
  INVALID_PARAM: (name) => `"${name}" must be a single value`,
})

// Each list parameter is optional and must be one string (not repeated). Empty → unset.
export function parseListQuery(query = {}) {
  const filters = {}
  for (const name of LIST_PARAMS) {
    const value = query[name]
    if (value === undefined || value === '') continue
    if (typeof value !== 'string') throw new AppError(400, LIST_MESSAGES.INVALID_PARAM(name))
    filters[name] = value.trim()
  }
  return filters
}

// The Mongo match for the parsed filters. Req 66 adds `search`, req 67 adds `advisor`,
// `status`, `from` and `to`. With no filters, everything is listed (req 65).
export async function buildListMatch(filters) {
  const conditions = []
  // Req 66 (Mohy)
  if (filters.search) conditions.push(await searchCondition(filters.search))
  // End Req 66 (Mohy)
  // Req 67 (Mohy)
  conditions.push(...(await filterConditions(filters)))
  // End Req 67 (Mohy)
  return conditions.length ? { $and: conditions } : {}
}

// Req 66 (Mohy)
// Search: student ID, course code, or the Advisor's name or GUC email. Case-insensitive
// partial match on the text as typed (regex characters are escaped). The referenced
// users and courses are looked up first, then matched by ID.
// G1: longer input is refused instead of building a large regex.
export const SEARCH_MAX_LENGTH = 100
export const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

async function searchCondition(search) {
  if (search.length > SEARCH_MAX_LENGTH) {
    throw new AppError(400, `Keep the search to ${SEARCH_MAX_LENGTH} characters`)
  }
  const pattern = new RegExp(escapeRegex(search), 'i')
  const ids = (docs) => docs.map((doc) => doc._id)
  const [students, advisors, courses] = await Promise.all([
    User.find({ studentId: pattern }).select('_id').lean(),
    User.find({ $or: [{ fullName: pattern }, { email: pattern }] })
      .select('_id')
      .lean(),
    Course.find({ code: pattern }).select('_id').lean(),
  ])
  return {
    $or: [
      { student: { $in: ids(students) } },
      { course: { $in: ids(courses) } },
      { requestedBy: { $in: ids(advisors) } },
    ],
  }
}
// End Req 66 (Mohy)

// Req 67 (Mohy)
// Filters: Advisor (who submitted), status, and a submission date range. `from` and
// `to` are whole days, both inclusive.
// H1: days are counted in GUC time, so a request sent at 01:00 Cairo time counts on
// that Cairo day.
export const FILTER_TIME_ZONE = 'Africa/Cairo'
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const DAY_MS = 24 * 60 * 60 * 1000
export const FILTER_MESSAGES = Object.freeze({
  INVALID_STATUS: `Status must be one of: ${Object.values(REQUEST_DECISION).join(', ')}`,
  INVALID_DATE: (name) => `"${name}" must be a real date written as YYYY-MM-DD`,
  RANGE_REVERSED: '"from" must be on or before "to"',
  INVALID_ADVISOR: 'Invalid Advisor ID',
  UNKNOWN_ADVISOR: 'No Advisor has this ID',
})

export function isCalendarDate(text) {
  if (typeof text !== 'string' || !DATE_PATTERN.test(text)) return false
  const date = new Date(`${text}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text
}

export const nextDay = (day) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10)

// How far `timeZone` is ahead of UTC at `instant` (ms).
function zoneOffset(instant, timeZone) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
      .formatToParts(new Date(instant))
      .map(({ type, value }) => [type, Number(value)]),
  )
  const local = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  )
  return local - instant
}

// The UTC instant when `day` (YYYY-MM-DD) starts in `timeZone`. The second pass
// handles a daylight-saving change at midnight (Egypt switches at 00:00).
export function startOfDay(day, timeZone = FILTER_TIME_ZONE) {
  const midnight = Date.parse(`${day}T00:00:00Z`)
  const first = midnight - zoneOffset(midnight, timeZone)
  return new Date(midnight - zoneOffset(first, timeZone))
}

// Checks status and dates (no database). Returns Mongo conditions or throws 400.
export function parseFilterValues({ status, from, to }, timeZone = FILTER_TIME_ZONE) {
  const conditions = []
  if (status !== undefined) {
    if (!Object.values(REQUEST_DECISION).includes(status)) {
      throw new AppError(400, FILTER_MESSAGES.INVALID_STATUS)
    }
    conditions.push({ status })
  }
  for (const [name, value] of [
    ['from', from],
    ['to', to],
  ]) {
    if (value !== undefined && !isCalendarDate(value)) {
      throw new AppError(400, FILTER_MESSAGES.INVALID_DATE(name))
    }
  }
  if (from && to && from > to) throw new AppError(400, FILTER_MESSAGES.RANGE_REVERSED)
  const createdAt = {}
  if (from) createdAt.$gte = startOfDay(from, timeZone)
  if (to) createdAt.$lt = startOfDay(nextDay(to), timeZone)
  if (from || to) conditions.push({ createdAt })
  return conditions
}

async function filterConditions(filters) {
  const conditions = parseFilterValues(filters)
  if (filters.advisor !== undefined) {
    if (!mongoose.isObjectIdOrHexString(filters.advisor)) {
      throw new AppError(400, FILTER_MESSAGES.INVALID_ADVISOR)
    }
    if (!(await User.exists({ _id: filters.advisor, role: ROLES.ADVISOR }))) {
      throw new AppError(400, FILTER_MESSAGES.UNKNOWN_ADVISOR)
    }
    conditions.push({ requestedBy: new mongoose.Types.ObjectId(filters.advisor) })
  }
  return conditions
}

// The Advisor select's options: every Advisor account, by name.
function listAdvisors() {
  return User.find({ role: ROLES.ADVISOR }).select('fullName email').sort({ fullName: 1 }).lean()
}
// End Req 67 (Mohy)

function toListItem(request) {
  const person = (user) =>
    user ? { _id: user._id, fullName: user.fullName, email: user.email ?? null } : null
  return {
    ...toRequestSummary(request),
    student: request.student
      ? {
          _id: request.student._id,
          fullName: request.student.fullName,
          studentId: request.student.studentId,
        }
      : null,
    advisor: person(request.requestedBy),
  }
}

export async function listRemovalRequests(query) {
  const filters = parseListQuery(query)
  const requests = await MandatoryRemovalRequest.find(await buildListMatch(filters))
    .select(`${REQUEST_FIELDS} student requestedBy`)
    .populate('student', 'fullName studentId')
    .populate('course', 'code name')
    .populate('requestedBy', 'fullName email')
    .sort({ createdAt: -1, _id: -1 })
    .limit(LIST_LIMIT)
    .lean()
  // Req 67 (Mohy)
  const advisors = await listAdvisors()
  // End Req 67 (Mohy)
  return { requests: requests.map(toListItem), filters, advisors }
}
// End Req 65 (Mohy)

// Req 68 (Mohy)
// One request's details for the Coordinator: who, what, why, the decision so far and
// every status change.
export const DETAIL_MESSAGES = Object.freeze({
  INVALID_ID: 'Invalid request ID',
  NOT_FOUND: 'Removal request not found',
})

const personSummary = (user) =>
  user && user.fullName
    ? { _id: user._id, fullName: user.fullName, email: user.email ?? null, role: user.role ?? null }
    : null

export async function getRemovalRequestDetails(requestId) {
  if (!mongoose.isObjectIdOrHexString(requestId)) {
    throw new AppError(400, DETAIL_MESSAGES.INVALID_ID)
  }
  const request = await MandatoryRemovalRequest.findById(requestId)
    .select(`${REQUEST_FIELDS} student requestedBy decidedBy history`)
    .populate('student', 'fullName studentId')
    .populate('course', 'code name creditHours')
    .populate('term', 'academicYear season')
    .populate('requestedBy', 'fullName email')
    .populate('decidedBy', 'fullName email role')
    .populate('history.by', 'fullName role')
    .lean()
  if (!request) throw new AppError(404, DETAIL_MESSAGES.NOT_FOUND)
  return {
    ...toListItem(request),
    course: request.course
      ? {
          _id: request.course._id,
          code: request.course.code,
          name: request.course.name ?? null,
          creditHours: request.course.creditHours ?? null,
        }
      : null,
    term: request.term
      ? {
          _id: request.term._id,
          academicYear: request.term.academicYear,
          season: request.term.season,
        }
      : null,
    decidedBy: personSummary(request.decidedBy),
    history: (request.history ?? []).map((entry) => ({
      status: entry.status,
      at: entry.at ?? null,
      note: entry.note ?? null,
      by: personSummary(entry.by),
    })),
  }
}
// End Req 68 (Mohy)

// Req 69 (Mohy)
// The Coordinator approves or rejects a pending request with a response note.
// Approval: the course stops being mandatory (the req 63 service treats an approved
// removal as not mandatory, C2) and leaves the term's unprocessed draft. Rejection
// changes nothing else: the course stays mandatory.

export const DECISIONS = Object.freeze([REQUEST_DECISION.APPROVED, REQUEST_DECISION.REJECTED])
// I1: "unprocessed draft" = a schedule req 63 may still edit (draft, reopened included).
// A schedule ready for student review or processed is left as it is.
export const UNPROCESSED_DRAFT_STATUSES = EDITABLE_SCHEDULE_STATUSES
// I2: only the mandatory entry of that course is removed; its other entries keep their
// slots. Seats the removed entry held are released (Slot.assignedCount follows
// schedules, see slot.model.js).
export const RELEASE_SEATS = true
// I3: the request's Advisor is told through a GENERAL notification (no removal type
// exists) with its own title; the link opens the student's workspace.
export const DECISION_NOTIFY_TYPE = NOTIFICATION_TYPES.GENERAL
export const decisionLink = (student) => `/students/${student._id ?? student}`

export const DECISION_MESSAGES = Object.freeze({
  INVALID_BODY: 'Send the decision and, when rejecting, a response note',
  INVALID_DECISION: `Decision must be one of: ${DECISIONS.join(', ')}`,
  NOTE_REQUIRED: 'Give a response note when rejecting',
  NOTE_TOO_LONG: `Keep the response note to ${EXPLANATION_MAX} characters`,
  ALREADY_DECIDED: (status) => `This request is already ${status}`,
  APPROVED: 'Removal approved',
  REJECTED: 'Removal rejected',
  TITLE: (status) => `Removal request ${status}`,
  NOTIFICATION: (status, code, student, note) =>
    `Your request to remove ${code} for ${student.fullName} (${student.studentId}) was ${status}` +
    (note ? `: ${note}` : ''),
})

// The body: { decision: 'approved' | 'rejected', note? }. Throws 400.
export function parseDecisionBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new AppError(400, DECISION_MESSAGES.INVALID_BODY)
  }
  const { decision } = body
  if (!DECISIONS.includes(decision)) {
    throw new AppError(400, DECISION_MESSAGES.INVALID_DECISION, [
      { field: 'decision', message: DECISION_MESSAGES.INVALID_DECISION },
    ])
  }
  if (body.note !== undefined && body.note !== null && typeof body.note !== 'string') {
    throw new AppError(400, DECISION_MESSAGES.INVALID_BODY)
  }
  const note = (body.note ?? '').trim()
  if (decision === REQUEST_DECISION.REJECTED && !note) {
    throw new AppError(400, DECISION_MESSAGES.NOTE_REQUIRED, [
      { field: 'note', message: DECISION_MESSAGES.NOTE_REQUIRED },
    ])
  }
  if (note.length > EXPLANATION_MAX) {
    throw new AppError(400, DECISION_MESSAGES.NOTE_TOO_LONG, [
      { field: 'note', message: DECISION_MESSAGES.NOTE_TOO_LONG },
    ])
  }
  return { decision, note: note || undefined }
}

// Drops the course's mandatory entry from the term's unprocessed draft (load, change,
// save). Returns what happened, for the response.
async function removeFromDraft(request) {
  const schedule = await StudentSchedule.findOne({ student: request.student, term: request.term })
  if (!schedule) return { draft: null, removedFromDraft: false }
  const summary = (doc) => ({ _id: doc._id, status: doc.status })
  if (!UNPROCESSED_DRAFT_STATUSES.includes(schedule.status)) {
    return { draft: summary(schedule), removedFromDraft: false }
  }
  const courseId = idOf(request.course)
  const removed = schedule.entries.filter((e) => e.isMandatory && idOf(e.course) === courseId)
  if (removed.length === 0) return { draft: summary(schedule), removedFromDraft: false }
  schedule.entries = schedule.entries.filter((entry) => !removed.includes(entry))
  await schedule.save()
  if (RELEASE_SEATS) {
    for (const slot of removed.flatMap((entry) => entry.slots ?? [])) {
      await Slot.updateOne(
        { _id: slot, assignedCount: { $gt: 0 } },
        { $inc: { assignedCount: -1 } },
      )
    }
  }
  return { draft: summary(schedule), removedFromDraft: true }
}

// PATCH. Order: body (400), ID (400), request (404), already decided (409), then on
// approval the draft, then the status change and the Advisor's notification.
// Known limit: two Coordinators deciding the same request at the same instant can both
// pass the pending check.
export async function decideRemovalRequest({ user, requestId, body }) {
  const { decision, note } = parseDecisionBody(body)
  if (!mongoose.isObjectIdOrHexString(requestId)) {
    throw new AppError(400, DETAIL_MESSAGES.INVALID_ID)
  }
  const request = await MandatoryRemovalRequest.findById(requestId)
  if (!request) throw new AppError(404, DETAIL_MESSAGES.NOT_FOUND)
  if (request.status !== REQUEST_DECISION.PENDING) {
    throw new AppError(409, DECISION_MESSAGES.ALREADY_DECIDED(request.status))
  }

  // The draft first: if it can't be changed, nothing is decided.
  const effects =
    decision === REQUEST_DECISION.APPROVED
      ? await removeFromDraft(request)
      : { draft: null, removedFromDraft: false }

  request.changeStatus(decision, user, note)
  request.decidedBy = user._id
  request.decidedAt = new Date()
  request.responseNote = note
  await request.save()

  const [student, course] = await Promise.all([
    User.findById(request.student).select('fullName studentId').lean(),
    Course.findById(request.course).select('code').lean(),
  ])
  await notify(
    request.requestedBy,
    DECISION_NOTIFY_TYPE,
    DECISION_MESSAGES.NOTIFICATION(decision, course?.code ?? 'the course', student, note),
    { title: DECISION_MESSAGES.TITLE(decision), link: decisionLink(student) },
  )

  const details = await getRemovalRequestDetails(request._id)
  const draftEntries = effects.removedFromDraft
    ? (
        await StudentSchedule.findById(effects.draft._id)
          .select('entries')
          .populate('entries.course', 'code')
          .lean()
      ).entries.map((entry) => entry.course?.code)
    : null
  return { request: details, effects: { ...effects, draftEntries } }
}
// End Req 69 (Mohy)
