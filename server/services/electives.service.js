import mongoose from 'mongoose'
import {
  ACCOUNT_STATUS,
  COURSE_RECORD_STATUS,
  COURSE_TYPES,
  ELECTIVES_PER_SEMESTER,
  ELECTIVE_SEMESTERS,
  ELECTIVE_STATUS,
  NOTIFICATION_TYPES,
  PUBLICATION_STATUS,
  ROLES,
  SCHEDULE_STATUS,
  SLOT_TYPES,
  meetingsClash,
} from '../constants/index.js'
import {
  AcademicRecord,
  CourseOffering,
  ElectivePreference,
  Notification,
  Slot,
  StudentSchedule,
  User,
} from '../models/index.js'
import AppError from '../utils/app-error.js'
import { resolveTerm, termSummary } from './schedules.service.js'

// Owner: Goda. Electives for normal students in semesters 9-10: students rank the
// published electives open to them, and the coordinator's assignment gives each
// student 2 of their choices, in order of GPA (best first on the GUC scale, then
// name), skipping electives that are full or clash with their week.

const isId = (value) => mongoose.isValidObjectId(value)
const { LECTURE, TUTORIAL, LAB } = SLOT_TYPES

const requiredTypes = (course) =>
  [
    [LECTURE, course.lectureHours],
    [TUTORIAL, course.tutorialHours],
    [LAB, course.labHours],
  ]
    .filter(([, hours]) => hours > 0)
    .map(([type]) => type)

const takesElectives = (student) =>
  student.role === ROLES.NORMAL_STUDENT && ELECTIVE_SEMESTERS.includes(student.currentSemester)

async function inTransaction(work) {
  const session = await mongoose.startSession()
  try {
    await session.withTransaction(work)
  } finally {
    await session.endSession()
  }
}

// Seats left for a student joining the elective: its tutorial (or lab, or lecture)
// groups decide how many more students fit.
function seatsLeft(course, slots) {
  const types = requiredTypes(course)
  const limiting = [TUTORIAL, LAB, LECTURE].find((type) => types.includes(type))
  return slots
    .filter((slot) => slot.slotType === limiting)
    .reduce((sum, slot) => sum + Math.max(0, slot.maxCapacity - slot.assignedCount), 0)
}

// Published electives this student may take in the term, minus courses they passed
// or already have.
async function availableElectives(student, term, schedule) {
  const offerings = await CourseOffering.find({
    term: term._id,
    publicationStatus: PUBLICATION_STATUS.PUBLISHED,
    eligibleGroups: { $elemMatch: { major: student.major, semester: student.currentSemester } },
  })
    .populate('course', 'code name creditHours courseType lectureHours tutorialHours labHours')
    .lean()
  const electives = offerings.filter((o) => o.course.courseType === COURSE_TYPES.ELECTIVE)
  const passed = new Set(
    (
      await AcademicRecord.find({
        student: student._id,
        status: COURSE_RECORD_STATUS.PASSED,
      })
        .select('course')
        .lean()
    ).map((record) => String(record.course)),
  )
  const inSchedule = new Set((schedule?.entries ?? []).map((entry) => String(entry.course)))
  const slots = await Slot.find({ offering: { $in: electives.map((o) => o._id) } }).lean()
  return electives
    .filter((o) => !passed.has(String(o.course._id)) && !inSchedule.has(String(o.course._id)))
    .map((offering) => ({
      ...offering,
      slots: slots.filter((slot) => slot.offering.equals(offering._id)),
    }))
    .sort((a, b) => a.course.code.localeCompare(b.course.code))
}

const offeringSummary = (offering) => ({
  _id: offering._id,
  course: {
    _id: offering.course._id,
    code: offering.course.code,
    name: offering.course.name,
    creditHours: offering.course.creditHours,
  },
  instructors: offering.instructors,
  seatsLeft: seatsLeft(offering.course, offering.slots),
})

function eligibility(student) {
  if (student.role !== ROLES.NORMAL_STUDENT) {
    return 'Advising students get their electives from their advisor'
  }
  if (!ELECTIVE_SEMESTERS.includes(student.currentSemester)) {
    return `Electives are chosen in semesters ${ELECTIVE_SEMESTERS.join(' and ')}`
  }
  return null
}

// ---------------------------------------------------------------------------
// Students: see and rank electives
// ---------------------------------------------------------------------------

export async function getMyElectives(user, { term: termId } = {}) {
  const term = await resolveTerm(termId)
  const reason = eligibility(user)
  const base = { term: termSummary(term), needed: ELECTIVES_PER_SEMESTER }
  if (reason) return { ...base, eligible: false, reason, electives: [], preference: null }

  const schedule = await StudentSchedule.findOne({ student: user._id, term: term._id })
    .populate('entries.course', 'code name creditHours courseType')
    .populate('entries.slots', 'slotType groupNumber lectureGroup meetings')
    .lean()
  const preference = await ElectivePreference.findOne({ student: user._id, term: term._id })
    .populate({
      path: 'choices',
      select: 'course',
      populate: { path: 'course', select: 'code name' },
    })
    .lean()
  const assigned = (schedule?.entries ?? []).filter(
    (entry) => entry.course.courseType === COURSE_TYPES.ELECTIVE,
  )
  const electives = await availableElectives(user, term, schedule)

  return {
    ...base,
    eligible: true,
    reason: null,
    hasGroup: Boolean(schedule && schedule.status === SCHEDULE_STATUS.PROCESSED),
    electives: electives.map(offeringSummary),
    preference: preference && {
      status: preference.status,
      choices: preference.choices.map((choice) => ({
        _id: choice._id,
        course: { code: choice.course.code, name: choice.course.name },
      })),
      assignedAt: preference.assignedAt ?? null,
      updatedAt: preference.updatedAt,
    },
    assigned: assigned.map((entry) => ({
      offering: entry.offering,
      course: entry.course,
      slots: entry.slots,
    })),
  }
}

export async function saveMyElectives(user, body, { term: termId } = {}) {
  const term = await resolveTerm(termId)
  const reason = eligibility(user)
  if (reason) throw new AppError(403, reason)

  const choices = body?.choices
  if (!Array.isArray(choices) || !choices.every(isId)) {
    throw new AppError(400, 'Send your electives as a ranked list')
  }
  const ids = choices.map(String)
  if (new Set(ids).size !== ids.length) {
    throw new AppError(400, 'Rank each elective only once')
  }

  const existing = await ElectivePreference.findOne({ student: user._id, term: term._id })
  if (existing && existing.status !== ELECTIVE_STATUS.PENDING) {
    throw new AppError(409, 'Your electives were already assigned, so your ranking is final')
  }

  const schedule = await StudentSchedule.findOne({ student: user._id, term: term._id }).lean()
  const available = await availableElectives(user, term, schedule)
  const availableIds = new Set(available.map((offering) => String(offering._id)))
  const unknown = ids.find((id) => !availableIds.has(id))
  if (unknown) {
    throw new AppError(400, 'One of your choices is not an elective open to you this term')
  }
  const minimum = Math.min(ELECTIVES_PER_SEMESTER, available.length)
  if (ids.length < minimum) {
    throw new AppError(
      400,
      `Rank at least ${minimum} elective${minimum === 1 ? '' : 's'}. More choices help if your first ones are full`,
    )
  }

  const preference =
    existing ?? new ElectivePreference({ student: user._id, term: term._id, choices: [] })
  preference.choices = ids
  await preference.save()
  return getMyElectives(user, { term: String(term._id) })
}

// ---------------------------------------------------------------------------
// Coordinator: overview and assignment
// ---------------------------------------------------------------------------

const byGpaThenName = (a, b) => {
  const gpa = (student) => (student.gpa == null ? Infinity : student.gpa)
  return gpa(a) - gpa(b) || a.fullName.localeCompare(b.fullName)
}

export async function getElectivesOverview({ term: termId } = {}) {
  const term = await resolveTerm(termId)
  const students = await User.find({
    role: ROLES.NORMAL_STUDENT,
    accountStatus: ACCOUNT_STATUS.ACTIVE,
    currentSemester: { $in: ELECTIVE_SEMESTERS },
  })
    .select('fullName studentId major currentSemester gpa')
    .lean()
  const preferences = await ElectivePreference.find({
    term: term._id,
    student: { $in: students.map((s) => s._id) },
  })
    .populate({ path: 'choices', select: 'course', populate: { path: 'course', select: 'code' } })
    .populate({ path: 'assigned', select: 'course', populate: { path: 'course', select: 'code' } })
    .lean()
  const preferenceOf = new Map(preferences.map((p) => [String(p.student), p]))

  const rows = students.sort(byGpaThenName).map((student) => {
    const preference = preferenceOf.get(String(student._id))
    return {
      student,
      status: preference?.status ?? null,
      choices: preference?.choices.map((choice) => choice.course.code) ?? [],
      assigned: preference?.assigned.map((offering) => offering.course.code) ?? [],
    }
  })
  const count = (status) => rows.filter((row) => row.status === status).length
  return {
    term: termSummary(term),
    totals: {
      students: rows.length,
      submitted: rows.filter((row) => row.status).length,
      pending: count(ELECTIVE_STATUS.PENDING),
      assigned: count(ELECTIVE_STATUS.ASSIGNED),
      partial: count(ELECTIVE_STATUS.PARTIAL),
      unassigned: count(ELECTIVE_STATUS.UNASSIGNED),
    },
    rows,
  }
}

// The groups a student would take in an elective: a lecture group with seats
// that fits their week, then a tutorial (and lab N = tutorial N) of that lecture
// group with seats that fits too. Null when no combination fits.
function chooseGroups(course, slots, busy) {
  const types = requiredTypes(course)
  const hasSeat = (slot) => slot.assignedCount < slot.maxCapacity
  const fits = (slot, taken) =>
    slot.meetings.every(
      (meeting) => ![...busy, ...taken].some((other) => meetingsClash(meeting, other)),
    )
  const ofType = (type) =>
    slots
      .filter((slot) => slot.slotType === type && hasSeat(slot))
      .sort((a, b) => a.groupNumber - b.groupNumber)

  const lectures = types.includes(LECTURE) ? ofType(LECTURE) : [null]
  const [firstType, secondType] = types.filter((type) => type !== LECTURE)
  for (const lecture of lectures) {
    if (lecture && !fits(lecture, [])) continue
    const withLecture = lecture ? lecture.meetings : []
    if (!firstType) return [lecture]
    const firsts = ofType(firstType).filter(
      (slot) => !lecture || slot.lectureGroup === lecture.groupNumber,
    )
    for (const first of firsts) {
      if (!fits(first, withLecture)) continue
      const chosen = [lecture, first].filter(Boolean)
      if (!secondType) return chosen
      const second = ofType(secondType).find(
        (slot) =>
          slot.groupNumber === first.groupNumber && fits(slot, [...withLecture, ...first.meetings]),
      )
      if (second) return [...chosen, second]
    }
  }
  return null
}

class SeatTaken extends Error {}

// Takes one seat in each chosen group and adds the elective to the schedule, all or
// nothing. A seat is only taken while the group has room (checked by MongoDB).
async function enrol(scheduleId, offering, chosen) {
  await inTransaction(async (session) => {
    for (const slot of chosen) {
      const result = await Slot.updateOne(
        { _id: slot._id, $expr: { $lt: ['$assignedCount', '$maxCapacity'] } },
        { $inc: { assignedCount: 1 } },
        { session },
      )
      if (result.modifiedCount === 0) throw new SeatTaken()
    }
    await StudentSchedule.updateOne(
      { _id: scheduleId },
      {
        $push: {
          entries: {
            course: offering.course._id,
            offering: offering._id,
            slots: chosen.map((slot) => slot._id),
          },
        },
      },
      { session },
    )
  })
}

export async function assignElectives({ term: termId } = {}) {
  const term = await resolveTerm(termId)
  const preferences = await ElectivePreference.find({
    term: term._id,
    status: ELECTIVE_STATUS.PENDING,
  }).populate('student', 'fullName studentId role accountStatus major currentSemester gpa')
  const queue = preferences
    .filter(
      (p) =>
        p.student && p.student.accountStatus === ACCOUNT_STATUS.ACTIVE && takesElectives(p.student),
    )
    .sort((a, b) => byGpaThenName(a.student, b.student))
  if (!queue.length) {
    return {
      results: [],
      waiting: [],
      totals: { assigned: 0, partial: 0, unassigned: 0, waiting: 0 },
      message: 'No rankings were waiting for assignment',
    }
  }

  // Everything the assignment reads, loaded once. Seat counts are kept up to date
  // in memory as students are placed; the database still guards every seat.
  const studentIds = queue.map((p) => p.student._id)
  const [offerings, schedules, passedRecords] = await Promise.all([
    CourseOffering.find({
      _id: { $in: queue.flatMap((p) => p.choices) },
      term: term._id,
      publicationStatus: PUBLICATION_STATUS.PUBLISHED,
    })
      .populate('course', 'code name courseType lectureHours tutorialHours labHours')
      .lean(),
    StudentSchedule.find({
      student: { $in: studentIds },
      term: term._id,
      status: SCHEDULE_STATUS.PROCESSED,
    })
      .populate('entries.course', 'courseType')
      .populate('entries.slots', 'meetings')
      .lean(),
    AcademicRecord.find({ student: { $in: studentIds }, status: COURSE_RECORD_STATUS.PASSED })
      .select('student course')
      .lean(),
  ])
  const electiveOfferings = offerings.filter((o) => o.course.courseType === COURSE_TYPES.ELECTIVE)
  const offeringById = new Map(electiveOfferings.map((o) => [String(o._id), o]))
  const slots = await Slot.find({ offering: { $in: electiveOfferings.map((o) => o._id) } }).lean()
  const slotsOf = (offering) => slots.filter((slot) => slot.offering.equals(offering._id))
  const scheduleOf = new Map(schedules.map((s) => [String(s.student), s]))
  const passedBy = new Map()
  for (const record of passedRecords) {
    const key = String(record.student)
    if (!passedBy.has(key)) passedBy.set(key, new Set())
    passedBy.get(key).add(String(record.course))
  }

  const results = []
  const waiting = []
  for (const preference of queue) {
    const student = preference.student
    const schedule = scheduleOf.get(String(student._id))
    if (!schedule) {
      waiting.push({ student: student.fullName, reason: 'has no group yet' })
      continue
    }

    const have = schedule.entries.filter(
      (entry) => entry.course.courseType === COURSE_TYPES.ELECTIVE,
    ).length
    const busy = schedule.entries.flatMap((entry) => entry.slots.flatMap((slot) => slot.meetings))
    const inSchedule = new Set(schedule.entries.map((entry) => String(entry.course._id)))
    const passed = passedBy.get(String(student._id)) ?? new Set()

    const assigned = []
    for (const choice of preference.choices) {
      if (have + assigned.length >= ELECTIVES_PER_SEMESTER) break
      const offering = offeringById.get(String(choice))
      if (!offering) continue
      const courseId = String(offering.course._id)
      if (inSchedule.has(courseId) || passed.has(courseId)) continue

      const chosen = chooseGroups(offering.course, slotsOf(offering), busy)
      if (!chosen) continue
      try {
        await enrol(schedule._id, offering, chosen)
      } catch (error) {
        if (!(error instanceof SeatTaken)) throw error
        // Someone else took the seat meanwhile: refresh the counts and move on.
        for (const slot of chosen) {
          const fresh = await Slot.findById(slot._id).select('assignedCount').lean()
          slot.assignedCount = fresh.assignedCount
        }
        continue
      }
      for (const slot of chosen) slot.assignedCount += 1
      assigned.push(offering)
      inSchedule.add(courseId)
      busy.push(...chosen.flatMap((slot) => slot.meetings))
    }

    const total = have + assigned.length
    preference.status =
      total >= ELECTIVES_PER_SEMESTER
        ? ELECTIVE_STATUS.ASSIGNED
        : total > 0
          ? ELECTIVE_STATUS.PARTIAL
          : ELECTIVE_STATUS.UNASSIGNED
    preference.assigned = [...preference.assigned, ...assigned.map((offering) => offering._id)]
    preference.assignedAt = new Date()
    const codes = assigned.map((offering) => offering.course.code)
    await Promise.all([
      preference.save(),
      Notification.create({
        user: student._id,
        type: NOTIFICATION_TYPES.ELECTIVES_ASSIGNED,
        title: codes.length ? 'Your electives were assigned' : 'No elective could be assigned',
        message: codes.length
          ? `You are taking ${codes.join(' and ')}. They are in your schedule now.`
          : 'All your ranked electives were full or clashed with your week. Contact the coordinator.',
        link: codes.length ? '/my-schedule' : '/electives',
      }),
    ])
    results.push({ student: student.fullName, status: preference.status, assigned: codes })
  }

  const count = (status) => results.filter((r) => r.status === status).length
  const assignedCount = count(ELECTIVE_STATUS.ASSIGNED)
  const partial = count(ELECTIVE_STATUS.PARTIAL)
  const none = count(ELECTIVE_STATUS.UNASSIGNED)
  return {
    results,
    waiting,
    totals: { assigned: assignedCount, partial, unassigned: none, waiting: waiting.length },
    message: results.length
      ? `Electives assigned: ${assignedCount} got both, ${partial} got one, ${none} got none`
      : 'No rankings were waiting for assignment',
  }
}
