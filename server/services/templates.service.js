import mongoose from 'mongoose'
import {
  ACCOUNT_STATUS,
  COURSE_TYPES,
  DAY_LABELS,
  MAJORS,
  NOTIFICATION_TYPES,
  PUBLICATION_STATUS,
  ROLES,
  SCHEDULE_STATUS,
  SEASON_LABELS,
  SLOT_TYPE_LABELS,
  SLOT_TYPES,
  meetingsClash,
  formatTime,
} from '../constants/index.js'
import {
  Course,
  CourseOffering,
  ScheduleTemplate,
  Slot,
  StudentSchedule,
  Term,
  User,
} from '../models/index.js'
import { notify } from './notification.service.js'
import AppError from '../utils/app-error.js'

// Owner: Goda. Standard schedule templates for normal students (reqs 28-30).

// Templates are for normal students, who always have a declared major.
const TEMPLATE_MAJORS = [MAJORS.CSEN, MAJORS.DMET]

const isId = (value) => mongoose.isValidObjectId(value)
const termLabel = (term) => `${SEASON_LABELS[term.season]} ${term.academicYear}`

// The slot types a course needs, from its curriculum hours (2 hours = 1 slot).
const requiredSlotTypes = (course) =>
  [
    [SLOT_TYPES.LECTURE, course.lectureHours],
    [SLOT_TYPES.TUTORIAL, course.tutorialHours],
    [SLOT_TYPES.LAB, course.labHours],
  ]
    .filter(([, hours]) => hours > 0)
    .map(([type]) => type)

const describeSlot = (code, slot) =>
  `${code} ${SLOT_TYPE_LABELS[slot.slotType].toLowerCase()} ${slot.groupNumber}`

// "CSEN 704 lab 1 (Tuesday 11:45)": which meeting of a group, for clash messages.
const describeMeeting = (code, slot, meeting) =>
  `${describeSlot(code, slot)} (${DAY_LABELS[meeting.day]} ${formatTime(meeting.startTime)})`

const populateTemplate = (query) =>
  query
    .populate('term', 'academicYear season')
    .populate('entries.course', 'code name creditHours')
    .populate('entries.slots', 'slotType groupNumber lectureGroup meetings')

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

// Checks the group fields; collects every problem so the form can show them all.
function validateGroupFields({ term, major, semester, studyGroup, status }) {
  const errors = []
  if (!isId(term)) errors.push({ field: 'term', message: 'Choose a term' })
  if (!TEMPLATE_MAJORS.includes(major))
    errors.push({ field: 'major', message: 'Choose CSEN or DMET' })
  if (!Number.isInteger(semester) || semester < 1 || semester > 10) {
    errors.push({ field: 'semester', message: 'Choose a semester from 1 to 10' })
  }
  if (!Number.isInteger(studyGroup) || studyGroup < 1) {
    errors.push({ field: 'studyGroup', message: 'Enter a group number of 1 or more' })
  }
  if (!Object.values(PUBLICATION_STATUS).includes(status)) {
    errors.push({ field: 'status', message: 'Choose draft or published' })
  }
  if (errors.length) throw new AppError(400, 'Some fields are invalid', errors)
}

// Turns [{ offering, slots: [slotId] }] into template entries, enforcing the
// scheduling rules: only published offerings of this term that are meant for this
// major and semester (reqs 22, 27), each course once, slots from that offering, at
// most one slot per type, and no timetable clashes. A published template must also
// give every course all the slot types it needs.
export async function resolveEntries(
  entries,
  { term, major, semester, requireComplete, studyGroup },
) {
  if (!Array.isArray(entries)) throw new AppError(400, 'Courses must be a list')
  if (entries.some((entry) => !isId(entry?.offering) || !Array.isArray(entry.slots))) {
    throw new AppError(400, 'Each course needs an offering and a list of slots')
  }
  if (entries.some((entry) => entry.slots.some((slotId) => !isId(slotId)))) {
    throw new AppError(400, 'One of the chosen slots is not valid')
  }

  const offeringIds = entries.map((entry) => entry.offering)
  const [offerings, slots] = await Promise.all([
    CourseOffering.find({ _id: { $in: offeringIds } }).populate(
      'course',
      'code name courseType lectureHours tutorialHours labHours',
    ),
    Slot.find({ _id: { $in: entries.flatMap((entry) => entry.slots) } }),
  ])
  const offeringById = new Map(offerings.map((offering) => [String(offering._id), offering]))
  const slotById = new Map(slots.map((slot) => [String(slot._id), slot]))

  const seenCourses = new Set()
  const chosen = []
  const resolved = entries.map((entry) => {
    const offering = offeringById.get(String(entry.offering))
    if (!offering || !offering.term.equals(term._id)) {
      throw new AppError(400, `A chosen course is not offered in ${termLabel(term)}`)
    }
    const { code } = offering.course
    if (offering.publicationStatus !== PUBLICATION_STATUS.PUBLISHED) {
      throw new AppError(
        400,
        `${code} is not published in ${termLabel(term)}, so it can't be scheduled yet`,
      )
    }
    const eligible = offering.eligibleGroups.some(
      (group) => group.major === major && group.semester === semester,
    )
    if (!eligible) {
      throw new AppError(
        400,
        `${code} is not offered to ${major} semester ${semester} in ${termLabel(term)}`,
      )
    }
    if (seenCourses.has(code)) throw new AppError(400, `${code} is added more than once`)
    seenCourses.add(code)
    // Students choose their own electives, so a group's standard schedule holds only
    // its shared courses.
    if (studyGroup != null && offering.course.courseType === COURSE_TYPES.ELECTIVE) {
      throw new AppError(
        400,
        `${code} is an elective. Students choose their own electives, so standard schedules hold only shared courses`,
      )
    }

    const entrySlots = [...new Set(entry.slots.map(String))].map((slotId) => {
      const slot = slotById.get(slotId)
      if (!slot || !slot.offering.equals(offering._id)) {
        throw new AppError(400, `A chosen slot does not belong to ${code}`)
      }
      return slot
    })
    for (const type of Object.values(SLOT_TYPES)) {
      if (entrySlots.filter((slot) => slot.slotType === type).length > 1) {
        throw new AppError(
          400,
          `Choose only one ${SLOT_TYPE_LABELS[type].toLowerCase()} group for ${code}`,
        )
      }
    }
    if (requireComplete) {
      const missing = requiredSlotTypes(offering.course).filter(
        (type) => !entrySlots.some((slot) => slot.slotType === type),
      )
      if (missing.length) {
        const names = missing.map((type) => SLOT_TYPE_LABELS[type].toLowerCase()).join(' and ')
        throw new AppError(
          400,
          `${code} needs a ${names} group before the template can be published`,
        )
      }
    }

    entrySlots.forEach((slot) => chosen.push({ code, slot, offering }))
    return {
      course: offering.course._id,
      offering: offering._id,
      slots: entrySlots.map((s) => s._id),
    }
  })

  if (studyGroup != null) await checkStudyGroup(chosen, offerings, studyGroup)

  // Every meeting of every chosen group against every meeting of the others; a
  // group's own meetings are already kept apart by the Slot model.
  const meetings = chosen.flatMap(({ code, slot }) =>
    slot.meetings.map((meeting) => ({ code, slot, meeting })),
  )
  for (let i = 0; i < meetings.length; i += 1) {
    for (let j = i + 1; j < meetings.length; j += 1) {
      const [a, b] = [meetings[i], meetings[j]]
      if (a.slot !== b.slot && meetingsClash(a.meeting, b.meeting)) {
        throw new AppError(
          400,
          `${describeMeeting(a.code, a.slot, a.meeting)} clashes with ${describeMeeting(b.code, b.slot, b.meeting)}`,
        )
      }
    }
  }
  return resolved
}

// Reqs 28-30 with the GUC structure: study group N takes tutorial and lab N in
// every course, plus the lecture group they belong to, which is the same in every
// course of the batch. Electives mix students from different groups, so their
// groups are chosen freely.
async function checkStudyGroup(chosen, offerings, studyGroup) {
  const core = offerings.filter((offering) => offering.course.courseType !== COURSE_TYPES.ELECTIVE)
  const isCore = ({ offering }) => offering.course.courseType !== COURSE_TYPES.ELECTIVE
  const typeName = (slot) => SLOT_TYPE_LABELS[slot.slotType].toLowerCase()

  for (const { code, slot } of chosen.filter(isCore)) {
    if (slot.slotType !== SLOT_TYPES.LECTURE && slot.groupNumber !== studyGroup) {
      throw new AppError(
        400,
        `Group ${studyGroup} takes ${code} ${typeName(slot)} ${studyGroup}, not ${typeName(slot)} ${slot.groupNumber}`,
      )
    }
  }

  // Which lecture group group N belongs to, from its tutorial and lab groups in
  // these courses (chosen or not). The offerings must agree.
  const own = await Slot.find({
    offering: { $in: core.map((offering) => offering._id) },
    slotType: { $ne: SLOT_TYPES.LECTURE },
    groupNumber: studyGroup,
  })
    .select('offering lectureGroup')
    .lean()
  const codeOf = (offeringId) =>
    core.find((offering) => offering._id.equals(offeringId)).course.code
  const [first, ...rest] = own
  const disagreeing = rest.find((slot) => slot.lectureGroup !== first.lectureGroup)
  if (disagreeing) {
    throw new AppError(
      400,
      `Group ${studyGroup} belongs to lecture group ${first.lectureGroup} in ${codeOf(first.offering)} but lecture group ${disagreeing.lectureGroup} in ${codeOf(disagreeing.offering)}. Fix the offerings first`,
    )
  }
  const lectureGroup = first?.lectureGroup
  if (lectureGroup == null) return

  for (const { code, slot } of chosen.filter(isCore)) {
    if (slot.slotType === SLOT_TYPES.LECTURE && slot.groupNumber !== lectureGroup) {
      throw new AppError(
        400,
        `Group ${studyGroup} belongs to lecture group ${lectureGroup}, so it takes ${code} lecture group ${lectureGroup}, not ${slot.groupNumber}`,
      )
    }
  }
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

// Terms for the term picker, newest first, plus the current one as the default.
export async function getTemplateOptions() {
  const [terms, current] = await Promise.all([
    Term.find().sort({ termStart: -1 }).select('academicYear season termStart'),
    Term.findCurrent(),
  ])
  return {
    terms: terms.map((term) => ({ _id: term._id, label: termLabel(term) })),
    currentTerm: current?._id ?? null,
  }
}

// Published offerings a template for this group may use, with their slots.
export async function getEligibleOfferings({ term, major, semester }) {
  if (!isId(term)) throw new AppError(400, 'Choose a term')
  const offerings = await CourseOffering.find({
    term,
    publicationStatus: PUBLICATION_STATUS.PUBLISHED,
    eligibleGroups: { $elemMatch: { major, semester: Number(semester) } },
  })
    .populate('course', 'code name creditHours courseType lectureHours tutorialHours labHours')
    .lean()

  const slots = await Slot.find({ offering: { $in: offerings.map((o) => o._id) } })
    .select('offering slotType groupNumber lectureGroup meetings')
    .sort({ slotType: 1, groupNumber: 1 })
    .lean()

  return offerings
    .filter((offering) => offering.course.courseType !== COURSE_TYPES.ELECTIVE)
    .map((offering) => ({
      _id: offering._id,
      course: offering.course,
      requiredSlotTypes: requiredSlotTypes(offering.course),
      slots: slots.filter((slot) => slot.offering.equals(offering._id)),
    }))
    .sort((a, b) => a.course.code.localeCompare(b.course.code))
}

// Templates in a term, each with how many students are assigned to its group.
export async function listTemplates({ term }) {
  if (!isId(term)) throw new AppError(400, 'Choose a term')
  const templates = await populateTemplate(
    ScheduleTemplate.find({ term }).sort({ major: 1, semester: 1, studyGroup: 1 }),
  )
  const counts = await StudentSchedule.aggregate([
    { $match: { template: { $in: templates.map((t) => t._id) } } },
    { $group: { _id: '$template', count: { $sum: 1 } } },
  ])
  const countOf = new Map(counts.map(({ _id, count }) => [String(_id), count]))
  return templates.map((t) => ({ ...t.toJSON(), studentCount: countOf.get(String(t._id)) ?? 0 }))
}

// One template with the students assigned to its group.
export async function getTemplate(id) {
  const template = await findTemplate(id, populateTemplate)
  const schedules = await StudentSchedule.find({ template: template._id })
    .populate('student', 'studentId fullName email accountStatus')
    .lean()
  const students = schedules
    .map((schedule) => schedule.student)
    .filter(Boolean)
    .sort((a, b) => a.studentId.localeCompare(b.studentId))
  return { template, students }
}

// ---------------------------------------------------------------------------
// Shared helpers for create, update and assign
// ---------------------------------------------------------------------------

async function findTemplate(id, wrap = (query) => query) {
  if (!isId(id)) throw new AppError(404, 'Template not found')
  const template = await wrap(ScheduleTemplate.findById(id))
  if (!template) throw new AppError(404, 'Template not found')
  return template
}

function readGroupFields(input, termId) {
  const fields = {
    term: termId,
    major: input.major,
    semester: Number(input.semester),
    studyGroup: Number(input.studyGroup),
    status: input.status ?? PUBLICATION_STATUS.DRAFT,
  }
  validateGroupFields(fields)
  return fields
}

// Each major, semester and group has one template per term.
async function assertGroupIsFree(term, fields, exceptId) {
  const taken = await ScheduleTemplate.exists({
    term: term._id,
    major: fields.major,
    semester: fields.semester,
    studyGroup: fields.studyGroup,
    ...(exceptId && { _id: { $ne: exceptId } }),
  })
  if (taken) {
    const message = `Group ${fields.studyGroup} already has a template for ${fields.major} semester ${fields.semester} in ${termLabel(term)}`
    throw new AppError(409, message, [{ field: 'studyGroup', message }])
  }
}

async function resolveTemplateEntries(input, term, fields) {
  const isPublished = fields.status === PUBLICATION_STATUS.PUBLISHED
  const entries = await resolveEntries(input.entries ?? [], {
    term,
    major: fields.major,
    semester: fields.semester,
    requireComplete: isPublished,
    studyGroup: fields.studyGroup,
  })
  if (isPublished && entries.length === 0) {
    throw new AppError(400, 'Add at least one course before publishing the template')
  }
  return entries
}

const slotIdsOf = (entries) => entries.flatMap((entry) => entry.slots.map(String))

// Seat changes per slot: +1 for every slot a student gains, -1 for every one they lose.
function addSeatChanges(changes, { from = [], to = [] }) {
  for (const id of from) changes.set(id, (changes.get(id) ?? 0) - 1)
  for (const id of to) changes.set(id, (changes.get(id) ?? 0) + 1)
  return changes
}

// Applies seat changes inside a transaction. A slot only gains seats while it has
// room (checked by MongoDB itself, so two coordinators can't overfill it).
async function applySeatChanges(changes, session) {
  const sorted = [...changes].filter(([, delta]) => delta !== 0).sort((a, b) => a[1] - b[1])
  for (const [slotId, delta] of sorted) {
    const filter = { _id: slotId }
    if (delta > 0) {
      filter.$expr = { $lte: [{ $add: ['$assignedCount', delta] }, '$maxCapacity'] }
    }
    const result = await Slot.updateOne(filter, { $inc: { assignedCount: delta } }, { session })
    if (result.modifiedCount === 0) {
      const slot = await Slot.findById(slotId)
        .populate({
          path: 'offering',
          select: 'course',
          populate: { path: 'course', select: 'code' },
        })
        .session(session)
      const left = slot.maxCapacity - slot.assignedCount
      throw new AppError(
        409,
        `${describeSlot(slot.offering.course.code, slot)} has ${left} ${left === 1 ? 'seat' : 'seats'} left, but ${delta} more ${delta === 1 ? 'is' : 'are'} needed`,
      )
    }
  }
}

// Runs `work` in a MongoDB transaction: either every change is saved or none is.
async function inTransaction(work) {
  const session = await mongoose.startSession()
  try {
    let result
    await session.withTransaction(async () => {
      result = await work(session)
    })
    return result
  } finally {
    await session.endSession()
  }
}

// A student's own electives in their schedule. They aren't part of the group's
// template, so they stay when the student moves group or the template changes.
async function electiveEntriesOf(schedule) {
  const courseIds = schedule.entries.map((entry) => entry.course)
  const electives = await Course.find({
    _id: { $in: courseIds },
    courseType: COURSE_TYPES.ELECTIVE,
  })
    .select('_id')
    .lean()
  const isElective = new Set(electives.map((course) => String(course._id)))
  return schedule.entries
    .filter((entry) => isElective.has(String(entry.course)))
    .map((entry) => (entry.toObject ? entry.toObject() : entry))
}

// A student's electives must still fit around the group's (new) shared courses.
async function assertElectivesFit(student, groupSlotIds, electives) {
  if (!electives.length) return
  const slots = await Slot.find({
    _id: { $in: [...groupSlotIds, ...slotIdsOf(electives)] },
  })
    .populate({ path: 'offering', select: 'course', populate: { path: 'course', select: 'code' } })
    .lean()
  const byId = new Map(slots.map((slot) => [String(slot._id), slot]))
  const electiveIds = new Set(slotIdsOf(electives))
  const meetingsOf = (ids) =>
    ids.flatMap((id) => {
      const slot = byId.get(id)
      return slot ? slot.meetings.map((meeting) => ({ slot, meeting })) : []
    })
  const group = meetingsOf(groupSlotIds.filter((id) => !electiveIds.has(id)))
  for (const own of meetingsOf([...electiveIds])) {
    const clash = group.find((other) => meetingsClash(own.meeting, other.meeting))
    if (clash) {
      throw new AppError(
        409,
        `${student.fullName}'s elective ${describeMeeting(own.slot.offering.course.code, own.slot, own.meeting)} clashes with ${describeMeeting(clash.slot.offering.course.code, clash.slot, clash.meeting)}`,
      )
    }
  }
}

// ---------------------------------------------------------------------------
// Create (req 28)
// ---------------------------------------------------------------------------

export async function createTemplate(input) {
  const fields = readGroupFields(input, input.term)
  const term = await Term.findById(fields.term)
  if (!term) {
    throw new AppError(404, 'That term no longer exists', [
      { field: 'term', message: 'Choose another term' },
    ])
  }
  await assertGroupIsFree(term, fields)
  const entries = await resolveTemplateEntries(input, term, fields)

  const template = await ScheduleTemplate.create({ ...fields, term: term._id, entries })
  return populateTemplate(ScheduleTemplate.findById(template._id))
}

// ---------------------------------------------------------------------------
// Update (req 29)
// ---------------------------------------------------------------------------

// The term stays fixed (its offerings are term-specific). While students are in
// the group, it keeps its major, semester and number and stays published, and
// their processed schedules follow the template's new slots.
export async function updateTemplate(id, input, coordinator) {
  const template = await findTemplate(id)
  const term = await Term.findById(template.term)
  const fields = readGroupFields(input, String(template.term))

  const schedules = await StudentSchedule.find({ template: template._id })
  const assigned = schedules.length
  if (assigned) {
    const studentsText = `${assigned} ${assigned === 1 ? 'student is' : 'students are'} assigned to this group`
    const identityChanged =
      fields.major !== template.major ||
      fields.semester !== template.semester ||
      fields.studyGroup !== template.studyGroup
    if (identityChanged) {
      throw new AppError(
        409,
        `${studentsText}, so its major, semester and group number can't change`,
      )
    }
    if (fields.status !== PUBLICATION_STATUS.PUBLISHED) {
      throw new AppError(
        409,
        `${studentsText}. Reassign them before moving the template back to draft`,
      )
    }
  }
  await assertGroupIsFree(term, fields, template._id)
  const entries = await resolveTemplateEntries(input, term, fields)

  const before = slotIdsOf(template.entries)
  const after = slotIdsOf(entries)
  const changes = new Map()
  for (let i = 0; i < assigned; i += 1) addSeatChanges(changes, { from: before, to: after })

  // Students keep their own electives, which must still fit the new times.
  const electivesOf = new Map()
  for (const schedule of schedules) {
    const electives = await electiveEntriesOf(schedule)
    if (electives.length) {
      const student = await User.findById(schedule.student).select('fullName').lean()
      await assertElectivesFit(student, after, electives)
    }
    electivesOf.set(String(schedule._id), electives)
  }

  await inTransaction(async (session) => {
    await applySeatChanges(changes, session)
    template.set({ ...fields, term: template.term, entries })
    await template.save({ session })
    for (const schedule of schedules) {
      schedule.entries = [...entries, ...electivesOf.get(String(schedule._id))]
      schedule.version += 1
      schedule.processedAt = new Date()
      schedule.processedBy = coordinator._id
      await schedule.save({ session })
    }
  })
  return getTemplate(template._id)
}

// ---------------------------------------------------------------------------
// Assign and reassign students (req 30)
// ---------------------------------------------------------------------------

// Normal students who match the group's major and semester, with the group they
// are in this term (if any).
export async function getAssignableStudents(id) {
  const template = await findTemplate(id)
  const students = await User.find({
    role: ROLES.NORMAL_STUDENT,
    accountStatus: ACCOUNT_STATUS.ACTIVE,
    major: template.major,
    currentSemester: template.semester,
  })
    .select('studentId fullName email')
    .sort({ studentId: 1 })
    .lean()

  const schedules = await StudentSchedule.find({
    term: template.term,
    student: { $in: students.map((s) => s._id) },
  })
    .populate('template', 'studyGroup')
    .lean()
  const scheduleOf = new Map(schedules.map((s) => [String(s.student), s]))

  return students.map((student) => {
    const schedule = scheduleOf.get(String(student._id))
    return {
      ...student,
      currentGroup: schedule?.template?.studyGroup ?? null,
      inThisGroup: Boolean(schedule?.template?._id.equals(template._id)),
    }
  })
}

// Creates or replaces each student's processed schedule from the group's published
// template, moving their seats, all in one transaction.
export async function assignStudents(id, { studentIds } = {}, coordinator) {
  const template = await findTemplate(id)
  if (template.status !== PUBLICATION_STATUS.PUBLISHED) {
    throw new AppError(409, 'Publish the template before assigning students to its group')
  }
  if (!Array.isArray(studentIds) || studentIds.length === 0 || !studentIds.every(isId)) {
    throw new AppError(400, 'Choose at least one student')
  }

  const ids = [...new Set(studentIds.map(String))]
  const students = await User.find({ _id: { $in: ids } })
  if (students.length !== ids.length)
    throw new AppError(404, 'One of the chosen students was not found')
  for (const student of students) {
    if (student.role !== ROLES.NORMAL_STUDENT) {
      throw new AppError(
        400,
        `${student.fullName} is not a normal student. Advising students get individual schedules`,
      )
    }
    if (student.accountStatus !== ACCOUNT_STATUS.ACTIVE) {
      throw new AppError(400, `${student.fullName}'s account is deactivated`)
    }
    if (student.major !== template.major || student.currentSemester !== template.semester) {
      throw new AppError(
        400,
        `${student.fullName} is a ${student.major} semester ${student.currentSemester} student, but this group is ${template.major} semester ${template.semester}`,
      )
    }
  }

  const schedules = await StudentSchedule.find({ term: template.term, student: { $in: ids } })
  const scheduleOf = new Map(schedules.map((s) => [String(s.student), s]))
  const moving = students.filter(
    (s) => !scheduleOf.get(String(s._id))?.template?.equals(template._id),
  )
  if (moving.length === 0) throw new AppError(400, 'The chosen students are already in this group')

  const newSlots = slotIdsOf(template.entries)
  const changes = new Map()
  // Students keep their own electives (seats unchanged), which must fit the new group.
  const electivesOf = new Map()
  for (const student of moving) {
    const existing = scheduleOf.get(String(student._id))
    const electives = existing ? await electiveEntriesOf(existing) : []
    await assertElectivesFit(student, newSlots, electives)
    electivesOf.set(String(student._id), electives)
    addSeatChanges(changes, {
      from: existing ? slotIdsOf(existing.entries) : [],
      to: [...newSlots, ...slotIdsOf(electives)],
    })
  }

  const now = new Date()
  await inTransaction(async (session) => {
    await applySeatChanges(changes, session)
    for (const student of moving) {
      const existing = scheduleOf.get(String(student._id))
      const fromTemplate = {
        template: template._id,
        entries: [
          ...template.entries.map((entry) => entry.toObject()),
          ...electivesOf.get(String(student._id)),
        ],
        status: SCHEDULE_STATUS.PROCESSED,
        processedAt: now,
        processedBy: coordinator._id,
      }
      if (existing) {
        existing.set(fromTemplate)
        existing.version += 1
        await existing.save({ session })
      } else {
        await new StudentSchedule({
          ...fromTemplate,
          student: student._id,
          term: template.term,
          createdBy: coordinator._id,
        }).save({ session })
      }
      student.studyGroup = template.studyGroup
      await student.save({ session })
      await notify(
        student,
        NOTIFICATION_TYPES.SCHEDULE_PROCESSED,
        'Your schedule has been processed and is ready to view.',
        { link: '/my-schedule', session },
      )
    }
  })

  const moved = moving.filter((s) => scheduleOf.has(String(s._id))).length
  const added = moving.length - moved
  const parts = [
    added && `${added} ${added === 1 ? 'student' : 'students'} assigned`,
    moved && `${moved} moved from another group`,
  ].filter(Boolean)
  return { assigned: added, moved, message: `${parts.join(', ')} to group ${template.studyGroup}` }
}
