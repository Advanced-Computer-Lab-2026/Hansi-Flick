import mongoose from 'mongoose'
import {
  EXTRA_HOURS_DECISION,
  EXTRA_HOURS_DECISION_LABELS,
  PUBLICATION_STATUS,
  REQUEST_DECISION,
  SCHEDULE_STATUS,
  SCHEDULE_STATUS_LABELS,
  SEASON_LABELS,
} from '../constants/index.js'
import {
  AcademicRecord,
  CourseOffering,
  ExtraHoursRequest,
  MandatoryRemovalRequest,
  StudentSchedule,
  User,
} from '../models/index.js'
import AppError from '../utils/app-error.js'
import { getAllowance } from './advising-details.service.js'
import {
  MESSAGES as DRAFT_MESSAGES,
  creationBlockReason,
  findAdvisingStudent,
  resolveTerm,
  toStudentSummary,
  toTermSummary,
} from './draft-schedule.service.js'
import { getMandatoryCourseCandidates } from './student-workspace.service.js'

// Owner: Mohy (req 63). An Advisor or Coordinator selects which mandatory-course
// candidates (req 61: failed and unattended courses) go into an advising student's
// draft schedule (req 62). Mandatory courses are selected first and use the student's
// credit-hour allowance (req 59). Other courses (req 71) must fit in what remains.

// ---- Assumptions (Mohy, pending TA): one constant each ----

// C1: only a draft can change (a reopened schedule is a draft with reopenedAt set).
export const EDITABLE = Object.freeze([SCHEDULE_STATUS.DRAFT])
// C2: an approved removal request for this student + course + term ends the obligation.
export const APPROVED_REMOVAL = REQUEST_DECISION.APPROVED
// C3: a candidate needs a published offering this term; otherwise it is shown,
// can't be selected and uses 0 hours. Why it isn't offered, checked in this order:
// the catalogue doesn't run it in the term's season (an empty offeringSeasons skips
// this check), there is no offering this term, or the offering isn't published yet.
export const NOT_OFFERED = Object.freeze({
  requiredStatus: PUBLICATION_STATUS.PUBLISHED,
  SEASON: 'season',
  NO_OFFERING: 'noOffering',
  UNPUBLISHED: 'unpublished',
  text: Object.freeze({
    season: (termSeason) => `Not offered in ${SEASON_LABELS[termSeason] ?? termSeason}`,
    noOffering: () => 'No offering this term',
    unpublished: () => 'Not published yet for this term',
  }),
})
// C4: the Advisor picks which offered candidates to include; their hours can't go over
// the allowance. Offered candidates left out are listed as warnings.
export const PICK_WITHIN_ALLOWANCE = true
// C5: a course in a pending or approved extra-hours request (bachelor-project courses
// included) can't also be mandatory, and extra-hours entries don't use the allowance.
export const EXTRA_HOURS_EXCLUDED = Object.freeze([
  EXTRA_HOURS_DECISION.PENDING,
  EXTRA_HOURS_DECISION.APPROVED,
])
// C6: semesters 1-2 have no allowance (req 59), so saving is blocked.
export const NULL_ALLOWANCE_BLOCKS = true
// C7: same rule as req 62 B10: the assigned Advisor or a Coordinator may save; any
// Advisor may view.
export { ONLY_ASSIGNED_ADVISOR } from './draft-schedule.service.js'
// C8: with no draft, GET still lists the candidates (saving needs a draft).
export const NO_DRAFT_SHOWS_CANDIDATES = true
// C9: the C6 block is about the student's state, not the request, so it is a 409.
export const NULL_ALLOWANCE_STATUS = 409
// C10: a course already in the draft as a non-mandatory entry can't be added again.
export const ALREADY_NON_MANDATORY_STATUS = 409
// C11: a saved mandatory entry that is no longer a valid candidate is shown and
// counted until the next save, which drops it.
export const STALE_MANDATORY_DROPPED_ON_SAVE = true
// C12: the bachelor project itself is not a course entry and uses no allowance hours.
export const BACHELOR_PROJECT_HOURS = 0
// C13: if mandatory + other courses would go over the allowance, saving is refused
// with 409 until other courses are removed. `remaining` never goes negative.
export const OTHERS_MUST_FIT_STATUS = 409

// Input sanity, not a business rule.
export const MAX_SELECTED_COURSES = 40

export const MESSAGES = Object.freeze({
  INVALID_BODY: 'Send the selected course IDs as a list in "courses"',
  TOO_MANY: `Select at most ${MAX_SELECTED_COURSES} courses`,
  INVALID_COURSE: 'Every selected course must be a valid course ID',
  DUPLICATE_COURSE: 'Each course can be selected only once',
  INVALID_TERM: DRAFT_MESSAGES.INVALID_TERM,
  NO_DRAFT: 'This student has no draft schedule for this term. Create one first',
  NOT_EDITABLE: (status) =>
    `This schedule is ${(SCHEDULE_STATUS_LABELS[status] ?? status).toLowerCase()}, so its mandatory courses can't change`,
  NULL_ALLOWANCE: 'Allowance not defined for this semester',
  NOT_ASSIGNED_ADVISOR:
    "Only the student's assigned Advisor or a Coordinator can change mandatory courses",
  NO_ASSIGNED_ADVISOR:
    'This student has no assigned Advisor, so only a Coordinator can change mandatory courses',
  ROLE_NOT_ALLOWED: 'Only an Advisor or a Coordinator can change mandatory courses',
  NOT_CANDIDATE: (label) => `${label} is not a failed or unattended course for this student`,
  REMOVED: (code) => `${code} is not mandatory: an approved removal applies`,
  IN_EXTRA_HOURS: (request) =>
    `In extra-hours request ${request.reference} (${EXTRA_HOURS_DECISION_LABELS[request.decision]?.toLowerCase() ?? request.decision})`,
  EXTRA_HOURS_SELECTED: (code, reference) =>
    `${code} is in extra-hours request ${reference}, so it can't also be mandatory`,
  NOT_OFFERED: (code, reason) => `${code}: ${reason}`,
  ALREADY_NON_MANDATORY: (code) =>
    `${code} is already in the draft as another course. Remove it there first`,
  OVER_ALLOWANCE: (hours, allowance) =>
    `The selected mandatory courses need ${hoursText(hours)} but the allowance is ${allowance}. Remove ${hoursText(hours - allowance)}`,
  OTHERS_OVER: (hours) => `Remove ${hoursText(hours)} of other courses first`,
  MISSING_COURSE: 'A schedule entry references a missing course. Contact support',
  SAVED: 'Mandatory courses saved',
})

const hoursText = (n) => `${n} hour${n === 1 ? '' : 's'}`
const idOf = (value) => String(value?._id ?? value)
const hoursOf = (course) => {
  if (typeof course?.creditHours !== 'number') throw new AppError(409, MESSAGES.MISSING_COURSE)
  return course.creditHours
}
const courseLabel = (course) => course?.code ?? 'This course'

// ---- Pure functions (unit-tested without a database) ----

// The request body's course list: an array of distinct course IDs. Throws 400.
export function parseCourseIds(value) {
  if (!Array.isArray(value)) throw new AppError(400, MESSAGES.INVALID_BODY)
  if (value.length > MAX_SELECTED_COURSES) throw new AppError(400, MESSAGES.TOO_MANY)
  if (!value.every((id) => typeof id === 'string' && mongoose.isObjectIdOrHexString(id))) {
    throw new AppError(400, MESSAGES.INVALID_COURSE)
  }
  const ids = value.map((id) => id.toLowerCase())
  if (new Set(ids).size !== ids.length) throw new AppError(400, MESSAGES.DUPLICATE_COURSE)
  return ids
}

// The allowance (req 59) against a schedule's entries. `entries` need `course`
// populated with creditHours. Exported for req 71 (Layal): other courses may only use
// `remaining`. Extra-hours entries are not counted (C5); the bachelor project uses
// BACHELOR_PROJECT_HOURS (C12).
export function getRemainingAllowance({ allowance, entries = [], bachelorProject = null }) {
  let usedMandatory = 0
  let usedOther = bachelorProject ? BACHELOR_PROJECT_HOURS : 0
  for (const entry of entries) {
    if (entry.extraHoursRequest) continue
    if (entry.isMandatory) usedMandatory += hoursOf(entry.course)
    else usedOther += hoursOf(entry.course)
  }
  if (allowance == null)
    return { allowance: null, usedMandatory, usedOther, remaining: null, overBy: 0 }
  const used = usedMandatory + usedOther
  return {
    allowance,
    usedMandatory,
    usedOther,
    remaining: Math.max(0, allowance - used),
    overBy: Math.max(0, used - allowance),
  }
}

// The strongest removal decision per course: approved beats pending beats rejected.
const REMOVAL_RANK = [
  REQUEST_DECISION.APPROVED,
  REQUEST_DECISION.PENDING,
  REQUEST_DECISION.REJECTED,
]
function removalByCourse(removals) {
  const result = new Map()
  for (const removal of removals) {
    const key = idOf(removal.course)
    const current = result.get(key)
    if (!current || REMOVAL_RANK.indexOf(removal.status) < REMOVAL_RANK.indexOf(current)) {
      result.set(key, removal.status)
    }
  }
  return result
}

// Course ID -> the first live extra-hours request (C5) that contains it.
function extraHoursByCourse(requests) {
  const result = new Map()
  for (const request of requests) {
    if (!EXTRA_HOURS_EXCLUDED.includes(request.decision)) continue
    for (const item of request.items ?? []) {
      const key = idOf(item.course)
      if (!result.has(key)) result.set(key, request)
    }
  }
  return result
}

// Why a candidate has no published offering (C3), or null when it has one. `course`
// needs offeringSeasons; `offering` is this term's offering of it, if any.
export function notOfferedReason({ course, offering, termSeason }) {
  if (offering?.publicationStatus === NOT_OFFERED.requiredStatus) return null
  const seasons = course?.offeringSeasons ?? []
  if (seasons.length > 0 && termSeason && !seasons.includes(termSeason)) return NOT_OFFERED.SEASON
  if (!offering) return NOT_OFFERED.NO_OFFERING
  return NOT_OFFERED.UNPUBLISHED
}

// Candidates (req 61) with what req 63 needs per course. `records` are all of the
// student's attempts with `course` populated; `offerings` are this term's offerings of
// those courses; `removals` this term's removal requests; `extraHoursRequests` this
// term's extra-hours requests; `entries` the draft's entries (course populated) or [];
// `termSeason` the term's season.
export function buildCandidates({
  records,
  termSeason,
  offerings = [],
  removals = [],
  extraHoursRequests = [],
  entries = [],
}) {
  const offeringOf = new Map(offerings.map((offering) => [idOf(offering.course), offering]))
  const removalOf = removalByCourse(removals)
  const extraHoursOf = extraHoursByCourse(extraHoursRequests)
  const selected = new Set(entries.filter((e) => e.isMandatory).map((e) => idOf(e.course)))

  return getMandatoryCourseCandidates(records).map(({ course, reasons }) => {
    const courseId = idOf(course)
    const offering = offeringOf.get(courseId)
    const notOffered = notOfferedReason({ course, offering, termSeason })
    const offered = notOffered === null
    const removalStatus = removalOf.get(courseId) ?? null
    const removed = removalStatus === APPROVED_REMOVAL
    const extraHours = extraHoursOf.get(courseId) ?? null
    let unavailableReason = null
    if (removed) unavailableReason = 'An approved removal applies'
    else if (extraHours) unavailableReason = MESSAGES.IN_EXTRA_HOURS(extraHours)
    else if (!offered) unavailableReason = NOT_OFFERED.text[notOffered](termSeason)
    return {
      course: {
        _id: course._id,
        code: course.code,
        name: course.name ?? null,
        creditHours: course.creditHours,
      },
      reasons: [...reasons],
      offered,
      notOfferedReason: notOffered,
      offering: offered ? offering._id : null,
      selected: selected.has(courseId),
      removed,
      removalStatus,
      inExtraHours: Boolean(extraHours),
      extraHoursReference: extraHours?.reference ?? null,
      selectable: unavailableReason === null,
      unavailableReason,
    }
  })
}

// Saved mandatory entries that are not (or no longer) a selectable candidate (C11).
export function findStaleMandatory(entries, candidates) {
  const byId = new Map(candidates.map((candidate) => [idOf(candidate.course), candidate]))
  return entries
    .filter((entry) => entry.isMandatory && !byId.get(idOf(entry.course))?.selectable)
    .map((entry) => {
      const candidate = byId.get(idOf(entry.course))
      return {
        course: {
          _id: entry.course._id ?? entry.course,
          code: entry.course.code ?? null,
          name: entry.course.name ?? null,
          creditHours: entry.course.creditHours ?? null,
        },
        reason: candidate?.unavailableReason ?? 'No longer a failed or unattended course',
      }
    })
}

// Notes for the Advisor (C4, C11, C13). Plain sentences; the UI shows them as a list.
export function buildWarnings({ candidates, stale, summary }) {
  const warnings = []
  const selectable = candidates.filter((candidate) => candidate.selectable)
  for (const candidate of selectable.filter((c) => !c.selected)) {
    warnings.push(`${candidate.course.code} is mandatory but not selected`)
  }
  const total = selectable.reduce((sum, candidate) => sum + candidate.course.creditHours, 0)
  if (summary.allowance != null && total > summary.allowance) {
    warnings.push(
      `Mandatory candidates total ${total} hours, more than the ${summary.allowance}-hour allowance. Request a removal or extra hours for the rest`,
    )
  }
  for (const entry of stale) {
    warnings.push(`${courseLabel(entry.course)} will be dropped on the next save: ${entry.reason}`)
  }
  if (summary.overBy > 0) {
    warnings.push(`The draft is ${hoursText(summary.overBy)} over the allowance`)
  }
  return warnings
}

// Checks a selection and returns the new mandatory entries, or throws. `otherEntries`
// are the draft's non-mandatory entries (course populated), which are kept.
export function validateSelection({
  courseIds,
  candidates,
  allowance,
  otherEntries = [],
  bachelorProject = null,
}) {
  if (allowance == null && NULL_ALLOWANCE_BLOCKS) {
    throw new AppError(NULL_ALLOWANCE_STATUS, MESSAGES.NULL_ALLOWANCE)
  }
  const ids = parseCourseIds(courseIds)
  const byId = new Map(candidates.map((candidate) => [idOf(candidate.course), candidate]))

  const problems = []
  const chosen = []
  for (const id of ids) {
    const candidate = byId.get(id)
    if (!candidate) problems.push(MESSAGES.NOT_CANDIDATE(`Course ${id}`))
    else if (candidate.removed) problems.push(MESSAGES.REMOVED(candidate.course.code))
    else if (candidate.inExtraHours) {
      problems.push(
        MESSAGES.EXTRA_HOURS_SELECTED(candidate.course.code, candidate.extraHoursReference),
      )
    } else if (!candidate.offered)
      problems.push(MESSAGES.NOT_OFFERED(candidate.course.code, candidate.unavailableReason))
    else chosen.push(candidate)
  }
  if (problems.length) {
    throw new AppError(
      400,
      problems.length === 1
        ? problems[0]
        : `${problems.length} selected courses can't be mandatory`,
      problems.map((message) => ({ field: 'courses', message })),
    )
  }

  const otherIds = new Set(otherEntries.map((entry) => idOf(entry.course)))
  const clash = chosen.find((candidate) => otherIds.has(idOf(candidate.course)))
  if (clash)
    throw new AppError(
      ALREADY_NON_MANDATORY_STATUS,
      MESSAGES.ALREADY_NON_MANDATORY(clash.course.code),
    )

  const hours = chosen.reduce((sum, candidate) => sum + candidate.course.creditHours, 0)
  if (PICK_WITHIN_ALLOWANCE && hours > allowance) {
    throw new AppError(400, MESSAGES.OVER_ALLOWANCE(hours, allowance))
  }
  const { usedOther } = getRemainingAllowance({ allowance, entries: otherEntries, bachelorProject })
  if (hours + usedOther > allowance) {
    throw new AppError(OTHERS_MUST_FIT_STATUS, MESSAGES.OTHERS_OVER(hours + usedOther - allowance))
  }

  return chosen.map((candidate) => ({
    course: candidate.course._id,
    offering: candidate.offering,
    slots: [],
    isMandatory: true,
  }))
}

// Why this user may not change mandatory courses now, or null. Who may (C7) reuses
// req 62's rule; only the wording changes.
const ACCESS_WORDING = new Map([
  [DRAFT_MESSAGES.NOT_ASSIGNED_ADVISOR, MESSAGES.NOT_ASSIGNED_ADVISOR],
  [DRAFT_MESSAGES.NO_ASSIGNED_ADVISOR, MESSAGES.NO_ASSIGNED_ADVISOR],
  [DRAFT_MESSAGES.ROLE_NOT_ALLOWED, MESSAGES.ROLE_NOT_ALLOWED],
])
export function accessBlockReason(user, student) {
  const reason = creationBlockReason(user, student)
  return reason ? (ACCESS_WORDING.get(reason) ?? reason) : null
}

export function editBlockReason({ user, student, schedule, allowance }) {
  return (
    accessBlockReason(user, student) ??
    (!schedule ? MESSAGES.NO_DRAFT : null) ??
    (!EDITABLE.includes(schedule.status) ? MESSAGES.NOT_EDITABLE(schedule.status) : null) ??
    (allowance == null && NULL_ALLOWANCE_BLOCKS ? MESSAGES.NULL_ALLOWANCE : null)
  )
}

// Allow-listed entry fields for the response (course populated).
function toEntrySummary(entry) {
  return {
    course: {
      _id: entry.course?._id ?? entry.course,
      code: entry.course?.code ?? null,
      name: entry.course?.name ?? null,
      creditHours: entry.course?.creditHours ?? null,
    },
    offering: entry.offering ?? null,
    isMandatory: Boolean(entry.isMandatory),
    extraHours: Boolean(entry.extraHoursRequest),
  }
}

// ---- Database steps ----

const COURSE_FIELDS = 'code name creditHours'
// Records also need the catalogue seasons for the C3 reason; the response allow-lists
// candidate fields, so offeringSeasons is not sent.
const RECORD_COURSE_FIELDS = `${COURSE_FIELDS} offeringSeasons`

async function loadStudent(studentId) {
  const student = await findAdvisingStudent(studentId)
  const academic = await User.findById(student._id).select('currentSemester gpa').lean()
  return { ...student, currentSemester: academic?.currentSemester, gpa: academic?.gpa }
}

function findScheduleQuery(studentId, termId) {
  return (
    StudentSchedule.findOne({ student: studentId, term: termId })
      // reopenReason is loaded because the model's pre-validate needs it with reopenedAt.
      .select('student term status entries bachelorProject reopenedAt reopenReason')
      .populate('entries.course', COURSE_FIELDS)
  )
}

// Records, this term's offerings, removals and extra-hours requests for one student.
async function loadCandidateSources(studentId, termId) {
  // All attempts: a passed retake resolves earlier failures (same query as req 61).
  const records = await AcademicRecord.find({ student: studentId })
    .select('course academicYear season status grade')
    .populate('course', RECORD_COURSE_FIELDS)
    .sort({ academicYear: -1, _id: 1 })
    .lean()
  const courseIds = [...new Set(records.map((record) => idOf(record.course)))]
  const [offerings, removals, extraHoursRequests] = await Promise.all([
    CourseOffering.find({ term: termId, course: { $in: courseIds } })
      .select('course publicationStatus')
      .lean(),
    MandatoryRemovalRequest.find({ student: studentId, term: termId, course: { $in: courseIds } })
      .select('course status')
      .lean(),
    ExtraHoursRequest.find({
      student: studentId,
      term: termId,
      decision: { $in: EXTRA_HOURS_EXCLUDED },
    })
      .select('reference decision items.course withBachelorProject')
      .lean(),
  ])
  return { records, offerings, removals, extraHoursRequests }
}

function buildResult({ user, student, term, schedule, sources }) {
  const allowanceInfo = getAllowance(student.currentSemester, student.gpa)
  const entries = schedule?.entries ?? []
  const candidates = buildCandidates({ ...sources, entries, termSeason: term.season })
  const stale = findStaleMandatory(entries, candidates)
  const summary = getRemainingAllowance({
    allowance: allowanceInfo.allowance,
    entries,
    bachelorProject: schedule?.bachelorProject ?? null,
  })
  const reason = editBlockReason({ user, student, schedule, allowance: allowanceInfo.allowance })
  return {
    student: toStudentSummary(student),
    term: toTermSummary(term),
    schedule: schedule
      ? {
          _id: schedule._id,
          status: schedule.status,
          reopenedAt: schedule.reopenedAt ?? null,
          entries: entries.map(toEntrySummary),
        }
      : null,
    allowance: {
      allowance: allowanceInfo.allowance,
      standardAllowance: allowanceInfo.standardAllowance,
      reduced: allowanceInfo.reduced,
      note: allowanceInfo.note,
    },
    usedMandatory: summary.usedMandatory,
    usedOther: summary.usedOther,
    remaining: summary.remaining,
    overBy: summary.overBy,
    candidates: NO_DRAFT_SHOWS_CANDIDATES || schedule ? candidates : [],
    staleMandatory: stale,
    warnings: buildWarnings({ candidates, stale, summary }),
    canEdit: { allowed: reason === null, reason },
  }
}

// GET: candidates, hours and whether this user may save. Any Advisor or Coordinator
// may view (C7), as in reqs 58, 61 and 62.
export async function getMandatoryCourses({ user, studentId, termId }) {
  const student = await loadStudent(studentId)
  const term = await resolveTerm(termId)
  const [schedule, sources] = await Promise.all([
    findScheduleQuery(student._id, term._id).lean(),
    loadCandidateSources(student._id, term._id),
  ])
  return buildResult({ user, student, term, schedule, sources })
}

// PUT: replace only the mandatory entries of the draft; other entries are kept.
// Order: body (400), student (400/404), access (403), term (400/404), draft (404),
// status (409), allowance (409), selection (400/409), then load, change, save()
// as CONTRIBUTING asks.
// Known limit: a non-mandatory course added (req 71) between this load and save() is
// overwritten, because save() writes the whole entries list.
export async function saveMandatoryCourses({ user, studentId, termId, courseIds }) {
  const ids = parseCourseIds(courseIds)
  const student = await loadStudent(studentId)
  const accessReason = accessBlockReason(user, student)
  if (accessReason) throw new AppError(403, accessReason)
  const term = await resolveTerm(termId)

  const schedule = await findScheduleQuery(student._id, term._id)
  if (!schedule) throw new AppError(404, MESSAGES.NO_DRAFT)
  if (!EDITABLE.includes(schedule.status)) {
    throw new AppError(409, MESSAGES.NOT_EDITABLE(schedule.status))
  }

  const { allowance } = getAllowance(student.currentSemester, student.gpa)
  const sources = await loadCandidateSources(student._id, term._id)
  const otherEntries = schedule.entries.filter((entry) => !entry.isMandatory)
  const candidates = buildCandidates({
    ...sources,
    entries: schedule.entries,
    termSeason: term.season,
  })
  const mandatoryEntries = validateSelection({
    courseIds: ids,
    candidates,
    allowance,
    otherEntries,
    bachelorProject: schedule.bachelorProject ?? null,
  })

  // C11: stale mandatory entries are not kept; only the new selection is.
  schedule.entries = [
    ...otherEntries.map((entry) => ({
      course: entry.course?._id ?? entry.course,
      offering: entry.offering,
      slots: [...(entry.slots ?? [])],
      isMandatory: false,
      ...(entry.extraHoursRequest ? { extraHoursRequest: entry.extraHoursRequest } : {}),
    })),
    ...mandatoryEntries,
  ]
  await schedule.save()

  const saved = await findScheduleQuery(student._id, term._id).lean()
  return buildResult({ user, student, term, schedule: saved, sources })
}
