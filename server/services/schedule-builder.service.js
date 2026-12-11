import { createHash } from 'node:crypto'
import mongoose from 'mongoose'
import {
  COURSE_RECORD_STATUS,
  COURSE_TYPES,
  EXTRA_HOURS_DECISION,
  MAJORS,
  MAX_TOTAL_CREDIT_HOURS,
  PUBLICATION_STATUS,
  REQUEST_DECISION,
  ROLES,
  SCHEDULE_STATUS,
  SETTLEMENT_STATUS,
} from '../constants/index.js'
import {
  AcademicRecord,
  CourseOffering,
  ExtraHoursRequest,
  MandatoryRemovalRequest,
  Slot,
  StudentSchedule,
  Term,
  User,
} from '../models/index.js'
import { getAllowance, getProbation } from './advising-details.service.js'
import { advisingElectiveIssue } from './advising-elective-eligibility.js'
import { EXTRA_HOURS_EXCLUDED, notOfferedReason } from './mandatory-courses.service.js'
import { getMandatoryCourseCandidates } from './student-workspace.service.js'
import { semesterInTerm } from './term-semester.js'
import AppError from '../utils/app-error.js'

const idOf = (value) => String(value?._id ?? value)
const COURSE_FIELDS = 'code name creditHours courseType curriculum prerequisites offeringSeasons'
const ACTIVE_SETTLEMENTS = [SETTLEMENT_STATUS.PAID, SETTLEMENT_STATUS.DEFERRED_TO_NEXT_INSTALLMENT]

function validId(value, label) {
  if (typeof value !== 'string' || !mongoose.isObjectIdOrHexString(value))
    throw new AppError(400, `Invalid ${label}`)
}
function checkRole(user) {
  if (
    ![ROLES.ADVISOR, ROLES.COORDINATOR].includes(user?.role) ||
    (user.role === ROLES.ADVISOR && user.inAdvisingSystem === false)
  )
    throw new AppError(403, 'Only an active Advisor or Coordinator can use the schedule builder')
}

export function creditSummary(entries, allowance, activatedExtraHours = 0) {
  const ids = new Set()
  let selected = 0
  for (const entry of entries) {
    const key = idOf(entry.course)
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
  const usableExtra =
    allowance === null
      ? 0
      : Math.min(activatedExtraHours, Math.max(0, MAX_TOTAL_CREDIT_HOURS - allowance))
  return {
    selected,
    allowed: allowance,
    extra: usableExtra,
    remaining: allowance === null ? null : allowance + usableExtra - selected,
  }
}

// Eligibility is checked again inside every save transaction, never accepted
// from the browser. Earlier semesters remain eligible for advising progression.
export function eligibleNonMandatoryOfferings(student, term, offerings, records, mandatoryIds) {
  const passed = new Set(
    records.filter((r) => r.status === COURSE_RECORD_STATUS.PASSED).map((r) => idOf(r.course)),
  )
  return offerings
    .filter((offering) => {
      const course = offering.course
      if (
        !course?.code ||
        offering.publicationStatus !== PUBLICATION_STATUS.PUBLISHED ||
        idOf(offering.term) !== idOf(term)
      )
        return false
      if (passed.has(idOf(course)) || mandatoryIds.has(idOf(course))) return false
      if (!course.offeringSeasons?.includes(term.season)) return false
      if (!course.prerequisites?.every((prerequisite) => passed.has(idOf(prerequisite))))
        return false
      const placement = course.curriculum?.find((item) => item.major === student.major)
      if (!placement || ![MAJORS.CSEN, MAJORS.DMET].includes(student.major)) return false
      if (course.courseType === COURSE_TYPES.ELECTIVE) {
        return (
          advisingElectiveIssue(student.major, student.currentSemester, offering.eligibleGroups) ===
          null
        )
      }
      return (
        Number.isInteger(placement.semester) &&
        placement.semester <= student.currentSemester &&
        offering.eligibleGroups?.some(
          (item) => item.major === student.major && item.semester <= student.currentSemester,
        )
      )
    })
    .sort((a, b) => a.course.code.localeCompare(b.course.code))
}

export function draftRevision(schedule) {
  if (!schedule) return null
  return createHash('sha256')
    .update(
      JSON.stringify({
        id: idOf(schedule),
        status: schedule.status,
        version: schedule.version,
        updatedAt: schedule.updatedAt,
        revision: schedule.__v,
        bachelorProject: schedule.bachelorProject,
        entries: schedule.entries.map((entry) => ({
          course: idOf(entry.course),
          offering: idOf(entry.offering),
          slots: entry.slots.map(idOf),
          isMandatory: entry.isMandatory,
          extraHoursRequest: entry.extraHoursRequest ? idOf(entry.extraHoursRequest) : null,
        })),
      }),
    )
    .digest('hex')
}

export function planOptionalCourses({ schedule, offeringIds, eligibleOfferings, mandatoryReady }) {
  if (schedule.status !== SCHEDULE_STATUS.DRAFT)
    throw new AppError(409, 'Only draft schedules can be edited')
  if (!Array.isArray(offeringIds) || offeringIds.some((value) => typeof value !== 'string'))
    throw new AppError(400, 'Choose a list of non-mandatory offerings')
  if (new Set(offeringIds).size !== offeringIds.length)
    throw new AppError(400, 'Choose each offering only once')
  const existing = new Map(schedule.entries.map((entry) => [idOf(entry.offering), entry]))
  const added = offeringIds.filter((key) => !existing.has(key))
  if (added.length && !mandatoryReady)
    throw new AppError(
      409,
      'Complete mandatory-course selection or obtain removal approval before adding other courses',
    )
  const mandatory = schedule.entries.filter((entry) => entry.isMandatory)
  const mandatoryCourses = new Set(mandatory.map((entry) => idOf(entry.course)))
  const options = new Map(eligibleOfferings.map((offering) => [idOf(offering), offering]))
  const optional = offeringIds.map((offeringId) => {
    const retained = existing.get(offeringId)
    if (retained?.isMandatory)
      throw new AppError(409, 'Mandatory courses cannot be added as non-mandatory courses')
    // Saving an incomplete draft must preserve existing courses even if their
    // eligibility changed; additions still require current eligibility.
    if (retained) return retained
    const offering = options.get(offeringId)
    if (!offering)
      throw new AppError(
        409,
        'A selected course is no longer eligible. Reload the available courses',
      )
    if (mandatoryCourses.has(idOf(offering.course)))
      throw new AppError(409, 'Mandatory courses cannot be added as non-mandatory courses')
    return { course: offering.course, offering: offering._id, slots: [], isMandatory: false }
  })
  const entries = [...mandatory, ...optional]
  if (new Set(entries.map((entry) => idOf(entry.course))).size !== entries.length)
    throw new AppError(409, 'Choose each course only once')
  return entries
}

async function context(user, studentId, termId, session = null) {
  checkRole(user)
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
  const records = await AcademicRecord.find({ student: student._id })
    .session(session)
    .populate('course', COURSE_FIELDS)
    .lean()
  const removals = await MandatoryRemovalRequest.find({
    student: student._id,
    term: term._id,
    status: REQUEST_DECISION.APPROVED,
  })
    .session(session)
    .lean()
  const waived = new Set(removals.map((request) => idOf(request.course)))
  const offerings = await CourseOffering.find({ term: term._id })
    .session(session)
    .populate('course', COURSE_FIELDS)
    .lean()
  const offeringByCourse = new Map(offerings.map((offering) => [idOf(offering.course), offering]))
  // Mohy's rule C5: a course in a pending or approved extra-hours request isn't mandatory.
  const inExtraHours = new Set(
    (
      await ExtraHoursRequest.find({
        student: student._id,
        term: term._id,
        decision: { $in: EXTRA_HOURS_EXCLUDED },
      })
        .session(session)
        .select('items.course')
        .lean()
    ).flatMap((request) => request.items.map((item) => idOf(item.course))),
  )
  const mandatoryIds = new Set(
    getMandatoryCourseCandidates(records)
      .filter(
        ({ course }) =>
          !waived.has(idOf(course)) &&
          !inExtraHours.has(idOf(course)) &&
          !notOfferedReason({
            course,
            offering: offeringByCourse.get(idOf(course)),
            termSeason: term.season,
          }),
      )
      .map(({ course }) => idOf(course)),
  )
  // Entries may reference an unpublished/deleted offering. Populate courses
  // independently so the draft remains inspectable and incomplete saves work.
  if (schedule)
    await schedule.populate({ path: 'entries.course', select: COURSE_FIELDS, options: { session } })
  if (schedule) {
    for (const entry of schedule.entries) {
      const courseId = idOf(entry.course)
      if (inExtraHours.has(courseId)) entry.isMandatory = false
      else if (mandatoryIds.has(courseId)) entry.isMandatory = true
    }
  }
  const requests = await ExtraHoursRequest.find({
    student: student._id,
    term: term._id,
    decision: EXTRA_HOURS_DECISION.APPROVED,
    settlementStatus: { $in: ACTIVE_SETTLEMENTS },
  })
    .session(session)
    .lean()
  const probation = getProbation(student.currentSemester, student.gpa)
  const allowance = getAllowance(student.currentSemester, student.gpa)
  const active = new Map()
  if (probation.probation === false)
    for (const request of requests)
      for (const item of request.items) {
        const old = active.get(idOf(item.course))
        if (!old || old.creditHours < item.creditHours)
          active.set(idOf(item.course), {
            ...item,
            requestId: request._id,
            withBachelorProject: request.withBachelorProject,
          })
      }
  // A future term counts the semester the student will be in then (Spring after
  // semester 5 is semester 6), so its courses are that semester's.
  const termSemester = await semesterInTerm(student.currentSemester, term, session)
  const eligibleOfferings = eligibleNonMandatoryOfferings(
    { major: student.major, currentSemester: termSemester },
    term,
    offerings,
    records,
    mandatoryIds,
  )
  const selectedMandatory = new Set(
    (schedule?.entries ?? [])
      .filter((entry) => entry.isMandatory)
      .map((entry) => idOf(entry.course)),
  )
  const missingMandatory = [...mandatoryIds].filter((key) => !selectedMandatory.has(key))
  const owner = user.role === ROLES.COORDINATOR || idOf(student.assignedAdvisor) === idOf(user)
  const blockedReason = !owner
    ? 'Only the assigned Advisor or a Coordinator can edit this draft'
    : !schedule
      ? 'Create a draft schedule for this student before adding courses'
      : schedule.status !== SCHEDULE_STATUS.DRAFT
        ? 'Only draft schedules can be edited'
        : null
  return {
    student,
    term,
    schedule,
    mandatoryIds,
    missingMandatory,
    eligibleOfferings,
    termSemester,
    active,
    allowance: allowance.allowance,
    allowanceNote: allowance.note,
    probation: probation.probation,
    blockedReason,
  }
}

function view(ctx) {
  const entries = ctx.schedule?.entries ?? []
  const extra = [...ctx.active.values()].reduce((sum, item) => sum + item.creditHours, 0)
  const credits = creditSummary(entries, ctx.allowance, extra)
  return {
    student: {
      _id: ctx.student._id,
      fullName: ctx.student.fullName,
      studentId: ctx.student.studentId,
    },
    termSemester: ctx.termSemester,
    term: { _id: ctx.term._id, academicYear: ctx.term.academicYear, season: ctx.term.season },
    schedule: ctx.schedule
      ? {
          _id: ctx.schedule._id,
          status: ctx.schedule.status,
          updatedAt: ctx.schedule.updatedAt,
          entries: entries.map((entry) => ({
            course: entry.course,
            offering: entry.offering,
            slots: entry.slots,
            isMandatory: entry.isMandatory,
            extraHoursRequest: entry.extraHoursRequest,
          })),
        }
      : null,
    revision: draftRevision(ctx.schedule),
    credits,
    eligibleOfferings: ctx.eligibleOfferings.map((offering) => ({
      _id: offering._id,
      course: offering.course,
      extraHoursRequest: ctx.active.get(idOf(offering.course))?.requestId ?? null,
    })),
    activatedCourseIds: [...ctx.active.keys()],
    allowance: credits.allowed,
    activatedExtraHours: credits.extra,
    allowanceNote: ctx.allowanceNote,
    editable: ctx.blockedReason === null,
    blockedReason: ctx.blockedReason,
    additionBlockedReason: ctx.missingMandatory.length
      ? 'Select all mandatory courses or obtain removal approval before adding other courses'
      : ctx.probation === null
        ? 'Record the student’s GPA before adding courses'
        : ctx.allowance === null
          ? 'No credit-hour allowance is defined for this semester'
          : null,
    bachelorProject: Boolean(ctx.schedule?.bachelorProject),
  }
}

export async function listBuilderStudents(user) {
  checkRole(user)
  const students = await User.find({
    role: ROLES.ADVISING_STUDENT,
    ...(user.role === ROLES.ADVISOR ? { assignedAdvisor: user._id } : {}),
  })
    .select('fullName studentId')
    .sort({ fullName: 1 })
    .lean()
  const terms = await Term.find()
    .select('academicYear season termStart termEnd')
    .sort({ termStart: -1 })
    .lean()
  const current = await Term.findCurrent()
  return { students, terms, currentTerm: current?._id ?? null }
}

export async function readBuilder(user, studentId, termId) {
  return view(await context(user, studentId, termId))
}

function parseSave(body) {
  if (
    !body ||
    typeof body !== 'object' ||
    Array.isArray(body) ||
    Object.keys(body).some((key) => !['term', 'revision', 'optionalOfferingIds'].includes(key))
  )
    throw new AppError(400, 'Provide only term, revision and optionalOfferingIds')
  validId(body.term, 'term ID')
  if (typeof body.revision !== 'string' || !/^[a-f0-9]{64}$/.test(body.revision))
    throw new AppError(400, 'Reload the draft to obtain its revision')
  if (!Array.isArray(body.optionalOfferingIds) || body.optionalOfferingIds.length > 100)
    throw new AppError(400, 'Choose up to 100 non-mandatory offerings')
  for (const offering of body.optionalOfferingIds) validId(offering, 'offering ID')
}

export async function saveBuilder(user, studentId, body) {
  checkRole(user)
  validId(studentId, 'student ID')
  parseSave(body)
  const session = await mongoose.startSession()
  try {
    let result
    await session.withTransaction(async () => {
      const ctx = await context(user, studentId, body.term, session)
      if (ctx.blockedReason)
        throw new AppError(
          ctx.schedule?.status === SCHEDULE_STATUS.DRAFT ? 403 : 409,
          ctx.blockedReason,
        )
      if (draftRevision(ctx.schedule) !== body.revision)
        throw new AppError(409, 'This draft changed since you loaded it. Reload it before saving')
      // Coordinate with offering publication/deletion endpoints using the same
      // term version lock. Retried transactions revalidate eligibility/revision.
      const term = await Term.findById(body.term).session(session)
      term.increment()
      await term.save({ session })
      const before = ctx.schedule.entries
      const existingIds = new Set(before.map((entry) => idOf(entry.offering)))
      const additions = body.optionalOfferingIds.filter((key) => !existingIds.has(key))
      const next = planOptionalCourses({
        schedule: ctx.schedule,
        offeringIds: body.optionalOfferingIds,
        eligibleOfferings: ctx.eligibleOfferings,
        mandatoryReady: ctx.missingMandatory.length === 0,
      })
      if (additions.length) {
        if (ctx.allowance === null || ctx.probation === null)
          throw new AppError(409, 'Record a valid semester and GPA before adding courses')
        const credits = creditSummary(
          next,
          ctx.allowance,
          [...ctx.active.values()].reduce((sum, item) => sum + item.creditHours, 0),
        )
        const baseHours = next
          .filter((entry) => !ctx.active.has(idOf(entry.course)))
          .reduce((sum, entry) => sum + entry.course.creditHours, 0)
        if (credits.remaining < 0 || baseHours > ctx.allowance)
          throw new AppError(
            409,
            'These courses exceed the allowed or activated extra credit hours',
          )
        if (ctx.schedule.bachelorProject) {
          const extras = next
          if (
            extras.length > 4 ||
            extras.some(
              (entry) =>
                ![COURSE_TYPES.CORE, COURSE_TYPES.HUMA].includes(entry.course.courseType) ||
                !ctx.active.get(idOf(entry.course))?.withBachelorProject,
            ) ||
            extras.filter((entry) => entry.course.courseType === COURSE_TYPES.CORE).length > 2 ||
            extras.filter((entry) => entry.course.courseType === COURSE_TYPES.HUMA).length > 2
          )
            throw new AppError(
              409,
              'Courses with the bachelor project require activated project extra hours, at most two core and two humanities courses',
            )
        }
      }
      // Tag only new, activated extra-hours selections; retained payment links
      // and all mandatory entries remain untouched.
      for (const entry of next)
        if (!existingIds.has(idOf(entry.offering))) {
          const active = ctx.active.get(idOf(entry.course))
          if (active) entry.extraHoursRequest = active.requestId
        }
      const kept = new Set(next.map((entry) => idOf(entry.offering)))
      const removed = before.filter((entry) => !kept.has(idOf(entry.offering)))
      const releasedSlots = new Set()
      for (const entry of removed)
        for (const slotId of entry.slots) {
          if (releasedSlots.has(idOf(slotId)))
            throw new AppError(409, 'The draft contains duplicate assigned slots')
          releasedSlots.add(idOf(slotId))
          const released = await Slot.updateOne(
            {
              _id: slotId,
              offering: entry.offering,
              term: ctx.term._id,
              assignedCount: { $gt: 0 },
            },
            { $inc: { assignedCount: -1 } },
            { session },
          )
          if (released.modifiedCount !== 1)
            throw new AppError(
              409,
              'An assigned slot could not be released. The draft was not changed',
            )
        }
      ctx.schedule.entries = next.map((entry) => ({
        course: entry.course._id,
        offering: entry.offering,
        slots: entry.slots,
        isMandatory: entry.isMandatory,
        extraHoursRequest: entry.extraHoursRequest,
      }))
      ctx.schedule.increment()
      await ctx.schedule.save({ session })
      result = view(await context(user, studentId, body.term, session))
    })
    return result
  } finally {
    await session.endSession()
  }
}
