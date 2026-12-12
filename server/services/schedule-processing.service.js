import mongoose from 'mongoose'
import {
  NOTIFICATION_TYPES,
  ROLES,
  SCHEDULE_ACTIVITY_ACTIONS,
  SCHEDULE_STATUS,
  SLOT_CHANGE_STATUS,
} from '../constants/index.js'
import {
  AcademicRecord,
  Course,
  CourseOffering,
  ExtraHoursRequest,
  MandatoryRemovalRequest,
  Slot,
  SlotChangeRequest,
  StudentSchedule,
  Term,
  User,
} from '../models/index.js'
import AppError from '../utils/app-error.js'
import { draftRevision } from './schedule-builder.service.js'
import { validateAdvisingSchedule } from './schedule-validation.service.js'
import { semesterInTerm } from './term-semester.js'
import { recordScheduleActivity } from './schedule-activity.service.js'
import { notify } from './notification.service.js'

const idOf = (value) => String(value?._id ?? value)
function assertRole(user) {
  if (
    ![ROLES.ADVISOR, ROLES.COORDINATOR].includes(user?.role) ||
    (user.role === ROLES.ADVISOR && user.inAdvisingSystem === false)
  )
    throw new AppError(403, 'Only an active Advisor or Coordinator can manage advising schedules')
}
function validId(value, label) {
  if (typeof value !== 'string' || !mongoose.isObjectIdOrHexString(value))
    throw new AppError(400, `Invalid ${label}`)
}

async function load(user, studentId, termId, session = null) {
  assertRole(user)
  validId(studentId, 'student ID')
  if (termId !== undefined) validId(termId, 'term ID')
  const student = await User.findOne({ _id: studentId, role: ROLES.ADVISING_STUDENT }).session(
    session,
  )
  if (!student) throw new AppError(404, 'Advising student not found')
  const term = termId ? await Term.findById(termId).session(session) : await Term.findCurrent()
  if (!term) throw new AppError(404, 'No academic term is configured')
  const schedule = await StudentSchedule.findOne({ student: student._id, term: term._id }).session(
    session,
  )
  if (!schedule) return { student, term, schedule: null }
  const catalogue = await Course.find().session(session).lean()
  const courseMap = new Map(catalogue.map((course) => [idOf(course), course]))
  const offerings = await CourseOffering.find({
    $or: [{ term: term._id }, { _id: { $in: schedule.entries.map((entry) => entry.offering) } }],
  })
    .session(session)
    .lean()
  const offeringMap = new Map(offerings.map((offering) => [idOf(offering), offering]))
  const slotIds = [...new Set(schedule.entries.flatMap((entry) => entry.slots.map(idOf)))]
  const slots = await Slot.find({ _id: { $in: slotIds } })
    .session(session)
    .lean()
  const slotMap = new Map(slots.map((slot) => [idOf(slot), slot]))
  const entries = schedule.entries.map((entry) => ({
    course: courseMap.get(idOf(entry.course)),
    offering: offeringMap.get(idOf(entry.offering)),
    slots: entry.slots.map((slot) => slotMap.get(idOf(slot))),
    isMandatory: entry.isMandatory,
    extraHoursRequest: entry.extraHoursRequest,
  }))
  const records = (await AcademicRecord.find({ student: student._id }).session(session).lean()).map(
    (record) => ({ ...record, course: courseMap.get(idOf(record.course)) }),
  )
  const removals = await MandatoryRemovalRequest.find({ student: student._id, term: term._id })
    .session(session)
    .lean()
  const extraRequests = await ExtraHoursRequest.find({ student: student._id, term: term._id })
    .session(session)
    .lean()
  const slotRequests = await SlotChangeRequest.find({ schedule: schedule._id })
    .session(session)
    .lean()
  const usage = slotIds.length
    ? await StudentSchedule.aggregate([
        { $match: { 'entries.slots': { $in: slots.map((slot) => slot._id) } } },
        { $unwind: '$entries' },
        { $unwind: '$entries.slots' },
        { $match: { 'entries.slots': { $in: slots.map((slot) => slot._id) } } },
        { $group: { _id: '$entries.slots', students: { $addToSet: '$student' } } },
      ]).session(session)
    : []
  const slotUsage = new Map(usage.map((row) => [idOf(row), row.students.length]))
  const validation = validateAdvisingSchedule({
    student,
    termSemester: await semesterInTerm(student.currentSemester, term, session),
    term,
    schedule,
    entries,
    termOfferings: offerings.filter((offering) => idOf(offering.term) === idOf(term)),
    records,
    removals,
    extraRequests,
    slotRequests,
    slotUsage,
    catalogue,
  })
  const pendingSlotRequests = slotRequests.filter(
    (request) => request.status === SLOT_CHANGE_STATUS.PENDING,
  ).length
  return { student, term, schedule, validation, slots, pendingSlotRequests }
}

// Which status actions this user can take now, each with the reason when not.
// accessReason: why this user can't change the schedule at all (or null).
// pendingSlotRequests: the student's undecided slot-change requests on this schedule.
export function scheduleActions(schedule, validation, accessReason, pendingSlotRequests = 0) {
  // status: the status (or statuses) the action starts from.
  const action = (status, valid, invalidReason) => ({
    allowed: Boolean(
      schedule && !accessReason && [status].flat().includes(schedule.status) && valid,
    ),
    reason:
      accessReason ??
      (!schedule
        ? 'Create a draft schedule first'
        : ![status].flat().includes(schedule.status)
          ? `This action requires a ${[status]
              .flat()
              .map((each) =>
                each === SCHEDULE_STATUS.DRAFT
                  ? 'draft'
                  : each === SCHEDULE_STATUS.PROCESSED
                    ? 'processed'
                    : 'ready-for-review',
              )
              .join(' or ')} schedule`
          : !valid
            ? invalidReason
            : null),
  })
  return {
    ready: action(
      SCHEDULE_STATUS.DRAFT,
      validation?.validForReview,
      'Resolve the schedule validation issues first',
    ),
    process: action(
      SCHEDULE_STATUS.READY_FOR_STUDENT_REVIEW,
      validation?.validForProcessing,
      'Resolve validation issues, pending requests and unsettled approvals first',
    ),
    // A schedule waiting for student review can also go back to Draft for changes.
    // Not while the student's slot-change requests are pending: they can't be decided
    // on a draft, and would then block processing.
    reopen: action(
      [SCHEDULE_STATUS.PROCESSED, SCHEDULE_STATUS.READY_FOR_STUDENT_REVIEW],
      schedule?.status !== SCHEDULE_STATUS.READY_FOR_STUDENT_REVIEW || !pendingSlotRequests,
      "Decide the student's pending slot-change requests before reopening",
    ),
  }
}

function view(ctx, user) {
  const { student, term, schedule, validation, pendingSlotRequests } = ctx
  const accessReason =
    user.role !== ROLES.COORDINATOR && idOf(student.assignedAdvisor) !== idOf(user)
      ? 'Only the assigned Advisor or a Coordinator can change this schedule'
      : null
  return {
    student: { _id: student._id, fullName: student.fullName, studentId: student.studentId },
    term: { _id: term._id, academicYear: term.academicYear, season: term.season },
    schedule: schedule
      ? {
          _id: schedule._id,
          status: schedule.status,
          version: schedule.version,
          readyForReviewAt: schedule.readyForReviewAt,
          processedAt: schedule.processedAt,
          reopenedAt: schedule.reopenedAt,
          reopenReason: schedule.reopenReason,
        }
      : null,
    revision: draftRevision(schedule),
    validation: validation ?? {
      issues: [],
      validForReview: false,
      validForProcessing: false,
      credits: null,
    },
    actions: scheduleActions(schedule, validation, accessReason, pendingSlotRequests),
  }
}

export async function readProcessing(user, studentId, termId) {
  return view(await load(user, studentId, termId), user)
}

export async function transitionSchedule(user, studentId, action, body) {
  assertRole(user)
  validId(studentId, 'student ID')
  const allowed = action === 'reopen' ? ['term', 'revision', 'reason'] : ['term', 'revision']
  if (
    !['ready', 'process', 'reopen'].includes(action) ||
    !body ||
    Array.isArray(body) ||
    typeof body !== 'object' ||
    Object.keys(body).some((key) => !allowed.includes(key))
  )
    throw new AppError(400, 'Invalid schedule action or fields')
  validId(body.term, 'term ID')
  if (typeof body.revision !== 'string' || !/^[a-f0-9]{64}$/.test(body.revision))
    throw new AppError(400, 'Reload the schedule before changing its status')
  if (
    action === 'reopen' &&
    (typeof body.reason !== 'string' || !body.reason.trim() || body.reason.trim().length > 1000)
  )
    throw new AppError(400, 'Provide a reopening reason of at most 1000 characters', [
      { field: 'reason', message: 'A reason of 1–1000 characters is required' },
    ])
  const session = await mongoose.startSession()
  try {
    let result
    await session.withTransaction(async () => {
      const ctx = await load(user, studentId, body.term, session)
      if (!ctx.schedule) throw new AppError(404, 'Draft schedule not found')
      if (user.role !== ROLES.COORDINATOR && idOf(ctx.student.assignedAdvisor) !== idOf(user))
        throw new AppError(403, 'This student is not assigned to you')
      if (draftRevision(ctx.schedule) !== body.revision)
        throw new AppError(409, 'The schedule changed. Reload it before continuing')
      const permitted = view(ctx, user).actions[action]
      if (!permitted.allowed) throw new AppError(409, permitted.reason, ctx.validation.issues)
      // Lock the term like offering mutations, and reserve each assigned slot's
      // current snapshot against concurrent slot/capacity writes. No seats change.
      if (action !== 'reopen') {
        ctx.term.increment()
        await ctx.term.save({ session })
        for (const slot of ctx.slots) {
          const doc = await Slot.findById(slot._id).session(session)
          doc.increment()
          await doc.save({ session })
        }
      }
      const schedule = ctx.schedule,
        now = new Date()
      if (action === 'ready') {
        schedule.status = SCHEDULE_STATUS.READY_FOR_STUDENT_REVIEW
        schedule.readyForReviewAt = now
        schedule.readyForReviewBy = user._id
        // These describe the current reopened draft. Historical reasons remain
        // permanently in ScheduleActivity, so existing workflow derivation moves on.
        schedule.reopenedAt = undefined
        schedule.reopenedBy = undefined
        schedule.reopenReason = undefined
      } else if (action === 'process') {
        schedule.status = SCHEDULE_STATUS.PROCESSED
        schedule.processedAt = now
        schedule.processedBy = user._id
        schedule.reopenedAt = undefined
        schedule.reopenedBy = undefined
        schedule.reopenReason = undefined
        schedule.version += 1
      } else {
        schedule.status = SCHEDULE_STATUS.DRAFT
        schedule.reopenedAt = now
        schedule.reopenedBy = user._id
        schedule.reopenReason = body.reason.trim()
        schedule.readyForReviewAt = undefined
        schedule.readyForReviewBy = undefined
        schedule.processedAt = undefined
        schedule.processedBy = undefined
        schedule.version += 1
      }
      schedule.increment()
      await schedule.save({ session })
      if (action !== 'ready')
        await recordScheduleActivity({
          schedule,
          action:
            action === 'process'
              ? SCHEDULE_ACTIVITY_ACTIONS.PROCESSED
              : SCHEDULE_ACTIVITY_ACTIONS.REOPENED,
          staff: user,
          reason: schedule.reopenReason,
          session,
        })
      const type =
        action === 'ready'
          ? NOTIFICATION_TYPES.SCHEDULE_READY_FOR_REVIEW
          : action === 'process'
            ? NOTIFICATION_TYPES.SCHEDULE_PROCESSED
            : NOTIFICATION_TYPES.SCHEDULE_REOPENED
      const message =
        action === 'ready'
          ? 'Your schedule is ready for review. You can view it and request slot changes before processing.'
          : action === 'process'
            ? 'Your schedule is finalized. You can view and download it.'
            : `Your schedule was reopened: ${schedule.reopenReason.replace(/[.!?]+$/, '')}. It will be visible again when it is ready for review.`
      await notify(ctx.student, type, message, { link: '/my-schedule', session })
      result = view(ctx, user)
    })
    return result
  } finally {
    await session.endSession()
  }
}
