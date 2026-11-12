import mongoose from 'mongoose'
import { ROLES, SCHEDULE_STATUS } from '../constants/index.js'
import { StudentSchedule, Term, User } from '../models/index.js'
import AppError from '../utils/app-error.js'

export const INTEGRATION_REASON =
  'Course editing is waiting for the mandatory-course, eligibility and extra-hours integrations.'

// Req 73: allowance must come from the advising policy, not client-provided hours.
// Unknown allowance remains unknown. Negative remaining hours expose a deficit.
export function creditSummary(entries, allowance, activatedExtraHours = 0) {
  const ids = new Set()
  let selected = 0
  for (const entry of entries) {
    const key = String(entry.course?._id ?? entry.course)
    if (ids.has(key)) throw new AppError(409, 'A course appears more than once in the draft')
    ids.add(key)
    if (!Number.isFinite(entry.course?.creditHours) || entry.course.creditHours < 0)
      throw new AppError(409, 'A selected course has unavailable credit hours')
    selected += entry.course.creditHours
  }
  if (allowance !== null && (!Number.isFinite(allowance) || allowance < 0))
    throw new AppError(409, 'Credit-hour allowance is unavailable')
  if (!Number.isFinite(activatedExtraHours) || activatedExtraHours < 0)
    throw new AppError(409, 'Activated extra hours are unavailable')
  return {
    selected,
    allowed: allowance,
    extra: activatedExtraHours,
    remaining: allowance === null ? null : allowance + activatedExtraHours - selected,
  }
}

// Contract for the future authoritative eligibility adapter. Retained entries are
// reused whole: slots, mandatory flags and payment links are never client-authored.
// Persistence/slot release must run in one coordinated transaction at integration.
export function planOptionalCourses({ schedule, offeringIds, eligibleOfferings, mandatoryReady }) {
  if (schedule.status !== SCHEDULE_STATUS.DRAFT)
    throw new AppError(409, 'Only draft schedules can be edited')
  if (!mandatoryReady) throw new AppError(409, 'Complete mandatory-course selection first')
  if (!Array.isArray(offeringIds) || offeringIds.some((value) => typeof value !== 'string'))
    throw new AppError(400, 'Choose a list of optional offerings')
  if (new Set(offeringIds).size !== offeringIds.length)
    throw new AppError(400, 'Choose each offering only once')
  const selected = new Set(offeringIds)
  const mandatory = schedule.entries.filter((entry) => entry.isMandatory)
  const mandatoryCourses = new Set(
    mandatory.map((entry) => String(entry.course?._id ?? entry.course)),
  )
  const options = new Map(eligibleOfferings.map((offering) => [String(offering._id), offering]))
  const optional = offeringIds.map((offeringId) => {
    const offering = options.get(offeringId)
    if (!offering) throw new AppError(409, 'A selected course is no longer eligible')
    if (mandatoryCourses.has(String(offering.course?._id ?? offering.course)))
      throw new AppError(409, 'Mandatory courses cannot be added as optional courses')
    const retained = schedule.entries.find((entry) => String(entry.offering) === offeringId)
    if (retained) return retained
    return { course: offering.course, offering: offering._id, slots: [], isMandatory: false }
  })
  const removed = schedule.entries.filter(
    (entry) => !entry.isMandatory && !selected.has(String(entry.offering)),
  )
  // Until the owners supply coordinated release/cancellation, fail explicitly.
  if (removed.some((entry) => entry.slots?.length || entry.extraHoursRequest))
    throw new AppError(
      409,
      'Remove assigned slots and resolve extra-hours links before removing this course',
    )
  const entries = [...mandatory, ...optional]
  const courses = entries.map((entry) => String(entry.course?._id ?? entry.course))
  if (new Set(courses).size !== courses.length)
    throw new AppError(409, 'Choose each course only once')
  return entries
}

function checkRole(user) {
  if (
    ![ROLES.ADVISOR, ROLES.COORDINATOR].includes(user?.role) ||
    (user.role === ROLES.ADVISOR && user.inAdvisingSystem === false)
  )
    throw new AppError(403, 'Only an active Advisor or Coordinator can use the schedule builder')
}

// Read-only until the policy adapters are integrated. No fallback authorizes
// additions based merely on an offering's eligibleGroups.
export async function readBuilder(user, studentId, termId) {
  checkRole(user)
  if (!mongoose.isObjectIdOrHexString(studentId)) throw new AppError(400, 'Invalid student ID')
  if (termId !== undefined && !mongoose.isObjectIdOrHexString(termId))
    throw new AppError(400, 'Invalid term ID')
  const student = await User.findOne({ _id: studentId, role: ROLES.ADVISING_STUDENT })
    .select('fullName studentId role')
    .lean()
  if (!student) throw new AppError(404, 'Advising student not found')
  const term = termId ? await Term.findById(termId) : await Term.findCurrent()
  if (!term) throw new AppError(404, 'No academic term is configured')
  const schedule = await StudentSchedule.findOne({ student: studentId, term: term._id })
    .select('entries status updatedAt')
    .populate('entries.course', 'code name creditHours')
    .lean()
  return {
    student,
    term: { _id: term._id, academicYear: term.academicYear, season: term.season },
    schedule,
    eligibleOfferings: [],
    allowance: null,
    activatedExtraHours: null,
    editable: false,
    blockedReason: INTEGRATION_REASON,
  }
}

export function saveBuilder(user) {
  checkRole(user)
  throw new AppError(503, INTEGRATION_REASON)
}
