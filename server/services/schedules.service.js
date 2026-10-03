import mongoose from 'mongoose'
import { ROLES, SCHEDULE_STATUS, SEASON_LABELS, STUDENT_ROLES } from '../constants/index.js'
import { StudentSchedule, Term, User } from '../models/index.js'
import AppError from '../utils/app-error.js'

// Owner: Goda. Viewing student schedules (reqs 31–33, 49).

const isId = (value) => mongoose.isValidObjectId(value)
const termLabel = (term) => `${SEASON_LABELS[term.season]} ${term.academicYear}`

// What a student may see of their own schedule (req 31): normal students only
// their processed schedule; advising students once it is ready for review or
// processed. Drafts, including reopened ones, stay hidden from the student.
const VISIBLE_TO_STUDENT = {
  [ROLES.NORMAL_STUDENT]: [SCHEDULE_STATUS.PROCESSED],
  [ROLES.ADVISING_STUDENT]: [SCHEDULE_STATUS.READY_FOR_STUDENT_REVIEW, SCHEDULE_STATUS.PROCESSED],
}

// The term asked for, or the current one.
export async function resolveTerm(termId) {
  if (termId !== undefined && !isId(termId)) throw new AppError(400, 'Choose a valid term')
  const term = termId ? await Term.findById(termId) : await Term.findCurrent()
  if (!term) throw new AppError(404, 'No academic term is set up yet')
  return term
}

export const termSummary = (term) => ({
  _id: term._id,
  label: termLabel(term),
  academicYear: term.academicYear,
  season: term.season,
  swapDeadline: term.swapDeadline,
})

export function loadSchedule(studentId, termId) {
  return StudentSchedule.findOne({ student: studentId, term: termId })
    .populate('entries.course', 'code name creditHours lectureHours tutorialHours labHours')
    .populate('entries.offering', 'instructors')
    .populate('entries.slots', 'slotType groupNumber day startTime endTime room')
    .populate('template', 'studyGroup')
    .lean()
}

// The shape every schedule view uses: courses sorted by code, each with its
// slots and instructors, and the total credit hours (req 32).
export function formatSchedule(schedule) {
  const entries = schedule.entries
    .map((entry) => ({
      course: entry.course,
      instructors: entry.offering?.instructors ?? [],
      isMandatory: entry.isMandatory,
      slots: entry.slots,
    }))
    .sort((a, b) => a.course.code.localeCompare(b.course.code))
  return {
    _id: schedule._id,
    status: schedule.status,
    version: schedule.version,
    studyGroup: schedule.template?.studyGroup ?? null,
    readyForReviewAt: schedule.readyForReviewAt ?? null,
    processedAt: schedule.processedAt ?? null,
    totalCreditHours: entries.reduce((sum, entry) => sum + entry.course.creditHours, 0),
    entries,
  }
}

// Req 31: a student's own schedule for a term, following the visibility rules.
// visibility: 'visible', 'notReady' (exists but not shown yet) or 'none'.
export async function getMySchedule(user, { term: termId } = {}) {
  const term = await resolveTerm(termId)
  const schedule = await loadSchedule(user._id, term._id)
  if (!schedule) return { term: termSummary(term), visibility: 'none', schedule: null }
  if (!VISIBLE_TO_STUDENT[user.role]?.includes(schedule.status)) {
    return { term: termSummary(term), visibility: 'notReady', schedule: null }
  }
  return { term: termSummary(term), visibility: 'visible', schedule: formatSchedule(schedule) }
}

// Req 31: staff viewing a student's schedule at any stage. Advisors work with
// advising students only; coordinators and administrators (read-only) see anyone.
export async function getStudentSchedule(viewer, studentId, { term: termId } = {}) {
  if (!isId(studentId)) throw new AppError(404, 'Student not found')
  const student = await User.findOne({ _id: studentId, role: { $in: STUDENT_ROLES } })
    .select('fullName studentId role major currentSemester')
    .lean()
  if (!student) throw new AppError(404, 'Student not found')
  if (viewer.role === ROLES.ADVISOR && student.role !== ROLES.ADVISING_STUDENT) {
    throw new AppError(403, "Advisors can view advising students' schedules only")
  }
  const term = await resolveTerm(termId)
  const schedule = await loadSchedule(student._id, term._id)
  return {
    term: termSummary(term),
    student,
    visibility: schedule ? 'visible' : 'none',
    schedule: schedule ? formatSchedule(schedule) : null,
  }
}
