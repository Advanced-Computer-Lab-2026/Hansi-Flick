import mongoose from 'mongoose'
import {
  Course,
  CourseOffering,
  ScheduleTemplate,
  Slot,
  StudentSchedule,
  Term,
} from '../models/index.js'
import {
  COURSE_TYPES,
  DAYS,
  DEFAULT_ELECTIVE_GROUPS,
  MAJORS,
  MEETING_FREQUENCIES,
  PUBLICATION_STATUS,
  SLOT_TYPES,
  TIME_SLOTS,
  MEETING_WEEKS,
  meetingsClash,
  DAY_LABELS,
  formatTime,
} from '../constants/index.js'
import AppError from '../utils/app-error.js'
import { copiedGroup, copiedOffering, offeringConflicts } from './offerings-duplication.js'

export const HOURS_FIELD = {
  [SLOT_TYPES.LECTURE]: 'lectureHours',
  [SLOT_TYPES.TUTORIAL]: 'tutorialHours',
  [SLOT_TYPES.LAB]: 'labHours',
}
const sameId = (a, b) => String(a) === String(b)
export const overlaps = meetingsClash
const fieldError = (field, message, status = 400) => {
  throw new AppError(status, message, [{ field, message }])
}
function objectFields(body, allowed) {
  if (!body || typeof body !== 'object' || Array.isArray(body))
    throw new AppError(400, 'Send an object')
  const unknown = Object.keys(body).filter((key) => !allowed.includes(key))
  if (unknown.length)
    throw new AppError(400, `These fields cannot be supplied: ${unknown.join(', ')}`)
}
function id(value, label) {
  if (typeof value !== 'string' || !mongoose.isObjectIdOrHexString(value))
    fieldError(label, `Choose a valid ${label}`)
  return value
}
export function instructorValues(value) {
  if (!Array.isArray(value) || !value.length)
    fieldError('instructors', 'Enter at least one instructor name')
  const names = value.map((name) => (typeof name === 'string' ? name.trim() : ''))
  if (names.some((name) => !name)) fieldError('instructors', 'Every instructor needs a name')
  if (new Set(names.map((name) => name.toLowerCase())).size !== names.length)
    fieldError('instructors', 'Enter each instructor only once')
  return names
}
// Electives have no fixed semester, so the administrator chooses who may take an
// elective offering (default: CSEN and DMET semesters 9 and 10). Core courses
// take their groups from the catalogue.
export function electiveGroups(value = DEFAULT_ELECTIVE_GROUPS) {
  if (!Array.isArray(value) || !value.length)
    fieldError('eligibleGroups', 'Choose at least one major and semester')
  const groups = value.map((group) => ({ major: group?.major, semester: group?.semester }))
  if (
    groups.some(
      (g) =>
        ![MAJORS.CSEN, MAJORS.DMET].includes(g.major) ||
        !Number.isInteger(g.semester) ||
        g.semester < 1 ||
        g.semester > 10,
    )
  )
    fieldError('eligibleGroups', 'Choose CSEN or DMET semesters from 1 to 10')
  const keys = groups.map((g) => `${g.major}:${g.semester}`)
  if (new Set(keys).size !== keys.length)
    fieldError('eligibleGroups', 'Choose each major and semester only once')
  return groups
}
const isElective = (course) => course.courseType === COURSE_TYPES.ELECTIVE

export function eligibleGroups(course, requested) {
  if (isElective(course)) return electiveGroups(requested ?? undefined)
  if (requested != null)
    fieldError('eligibleGroups', 'Core courses take their eligible groups from the catalogue')
  const placements = course.curriculum ?? []
  if (
    !placements.length ||
    placements.some(
      (p) =>
        ![MAJORS.CSEN, MAJORS.DMET].includes(p.major) ||
        !Number.isInteger(p.semester) ||
        p.semester < 1 ||
        p.semester > 10,
    )
  ) {
    fieldError(
      'course',
      'This course needs fixed major/semester placements in the catalogue before it can be offered to normal students',
    )
  }
  return placements.map(({ major, semester }) => ({ major, semester }))
}
export function groupValues(body, course, prefix = '') {
  objectFields(body, ['slotType', 'groupNumber', 'lectureGroup', 'maxCapacity', 'meetings'])
  const fail = (field, message) => fieldError(`${prefix}${field}`, message)
  if (!Object.values(SLOT_TYPES).includes(body.slotType))
    fail('slotType', 'Choose lecture, tutorial or lab')
  const hours = course[HOURS_FIELD[body.slotType]]
  if (!Number.isInteger(hours) || hours <= 0)
    fail('slotType', 'This course does not have supported hours for this group type')
  for (const field of ['groupNumber', 'maxCapacity']) {
    if (!Number.isSafeInteger(body[field]) || body[field] < 1)
      fail(field, 'Enter a positive whole number')
  }
  if (
    body.slotType !== SLOT_TYPES.LECTURE &&
    (!Number.isSafeInteger(body.lectureGroup) || body.lectureGroup < 1)
  )
    fail('lectureGroup', 'Choose the lecture group this group belongs to')
  if (body.slotType === SLOT_TYPES.LECTURE && body.lectureGroup != null)
    fail('lectureGroup', 'Only tutorial and lab groups belong to a lecture group')
  if (!Array.isArray(body.meetings) || !body.meetings.length)
    fail('meetings', 'Add the required meetings')
  const meetings = body.meetings.map((meeting, index) => {
    objectFields(meeting, ['day', 'startTime', 'endTime', 'room', 'frequency', 'weeks'])
    const key = `meetings.${index}.`
    if (!Object.values(DAYS).includes(meeting.day)) fail(`${key}day`, 'Choose a day')
    if (
      !TIME_SLOTS.some(
        (time) => time.startTime === meeting.startTime && time.endTime === meeting.endTime,
      )
    )
      fail(`${key}startTime`, 'Choose one of the five daily time slots')
    if (typeof meeting.room !== 'string' || !meeting.room.trim()) fail(`${key}room`, 'Enter a room')
    if (!Object.values(MEETING_FREQUENCIES).includes(meeting.frequency))
      fail(`${key}frequency`, 'Choose a valid meeting frequency')
    if (
      meeting.frequency === MEETING_FREQUENCIES.BIWEEKLY &&
      !Object.values(MEETING_WEEKS).includes(meeting.weeks)
    )
      fail(`${key}weeks`, 'Choose odd or even weeks')
    if (meeting.frequency === MEETING_FREQUENCIES.WEEKLY && meeting.weeks != null)
      fail(`${key}weeks`, 'Only every-other-week meetings have odd or even weeks')
    return {
      ...(meeting.frequency === MEETING_FREQUENCIES.BIWEEKLY ? { weeks: meeting.weeks } : {}),
      day: meeting.day,
      startTime: meeting.startTime,
      endTime: meeting.endTime,
      room: meeting.room.trim().toUpperCase(),
      frequency: meeting.frequency,
    }
  })
  for (let i = 0; i < meetings.length; i++)
    for (let j = i + 1; j < meetings.length; j++) {
      if (overlaps(meetings[i], meetings[j]))
        fail('meetings', 'Meetings in the same group cannot overlap')
    }
  return {
    ...(body.slotType !== SLOT_TYPES.LECTURE ? { lectureGroup: body.lectureGroup } : {}),
    slotType: body.slotType,
    groupNumber: body.groupNumber,
    maxCapacity: body.maxCapacity,
    meetings,
  }
}
export function validateGroupSet(groups, course, requireComplete = true) {
  const keys = groups.map((g) => `${g.slotType}:${g.groupNumber}`)
  if (new Set(keys).size !== keys.length)
    fieldError('groups', 'Group numbers must be unique within each type')
  if (requireComplete)
    for (const [type, field] of Object.entries(HOURS_FIELD)) {
      if (course[field] > 0 && !groups.some((g) => g.slotType === type))
        fieldError('groups', `Add at least one ${type} group`)
    }
}
function meetingsOf(group) {
  // Read old records without pretending that their missing meetings are complete.
  if (group.meetings?.length) return group.meetings
  return group.day
    ? [
        {
          day: group.day,
          startTime: group.startTime,
          endTime: group.endTime,
          room: group.room,
          frequency: MEETING_FREQUENCIES.WEEKLY,
        },
      ]
    : []
}
function groupJson(group) {
  return {
    ...group,
    meetings: meetingsOf(group),
    needsMigration: !group.meetings?.length,
    remainingCapacity: group.maxCapacity - group.assignedCount,
  }
}
export async function listOfferings(termId) {
  id(termId, 'term')
  if (!(await Term.exists({ _id: termId }))) throw new AppError(404, 'Term not found')
  return CourseOffering.find({ term: termId })
    .populate('course')
    .populate('term', 'academicYear season')
    .sort({ createdAt: -1 })
    .lean()
}
export async function getOffering(offeringId) {
  id(offeringId, 'offering')
  const offering = await CourseOffering.findById(offeringId)
    .populate('course')
    .populate('term', 'academicYear season')
    .lean()
  if (!offering) throw new AppError(404, 'Offering not found')
  const groups = await Slot.find({ offering: offeringId })
    .sort({ slotType: 1, groupNumber: 1 })
    .lean()
  const [templates, schedules] = await Promise.all([
    ScheduleTemplate.find({ 'entries.offering': offeringId })
      .select('major semester studyGroup entries')
      .lean(),
    StudentSchedule.find({ 'entries.offering': offeringId }).select('entries').lean(),
  ])
  const usedIds = new Set(
    [...templates, ...schedules].flatMap((s) => s.entries.flatMap((e) => e.slots.map(String))),
  )
  return {
    ...offering,
    conflicts: await conflictsForOffering(offering, null),
    groups: groups.map((g) => ({
      ...groupJson(g),
      identityLocked: g.assignedCount > 0 || usedIds.has(String(g._id)),
    })),
  }
}
async function findOffering(offeringId, session) {
  id(offeringId, 'offering')
  const offering = await CourseOffering.findById(offeringId).session(session)
  if (!offering) throw new AppError(404, 'Offering not found')
  return offering
}
async function findCourse(courseId, session) {
  const course = await Course.findById(courseId).session(session)
  if (!course) throw new AppError(404, 'Catalogue course not found')
  return course
}
async function transaction(work) {
  const session = await mongoose.startSession()
  try {
    let result
    await session.withTransaction(async () => {
      result = await work(session)
    })
    return result
  } catch (error) {
    if (error instanceof mongoose.Error.ValidationError)
      throw new AppError(
        400,
        Object.values(error.errors)
          .map((e) => e.message)
          .join('; '),
      )
    throw error
  } finally {
    await session.endSession()
  }
}
// Serialize room allocations by offerings endpoints within a term. Incrementing
// its version guarantees a write conflict/retry for concurrent transactions.
async function lockTerm(termId, session) {
  const term = await Term.findById(termId).session(session)
  if (!term) throw new AppError(404, 'Term not found')
  term.increment()
  await term.save({ session })
  return term
}
async function termConflicts(termId, session) {
  const offerings = await CourseOffering.find({ term: termId })
    .session(session)
    .populate('course', 'code name')
    .populate('term', 'academicYear season')
    .lean()
  const groups = await Slot.find({ term: termId }).session(session).lean()
  return offeringConflicts(offerings, groups)
}
async function conflictsForOffering(offering, session) {
  return (await termConflicts(offering.term?._id ?? offering.term, session)).filter((conflict) =>
    conflict.offeringIds.includes(String(offering._id)),
  )
}

export async function duplicateOfferings(body) {
  objectFields(body, ['sourceTerm', 'targetTerm'])
  id(body.sourceTerm, 'sourceTerm')
  id(body.targetTerm, 'targetTerm')
  if (sameId(body.sourceTerm, body.targetTerm))
    fieldError('targetTerm', 'Choose a different target term')
  return transaction(async (session) => {
    // Lock in a stable order; source group edits and concurrent target creation
    // use these same term locks. A retry rebuilds all results from fresh data.
    const terms = new Map()
    for (const termId of [body.sourceTerm, body.targetTerm].sort())
      terms.set(termId, await lockTerm(termId, session))
    const source = terms.get(body.sourceTerm)
    const target = terms.get(body.targetTerm)
    if (source.termStart >= target.termStart)
      fieldError('sourceTerm', 'The source term must start before the target term')
    // Cross-season copying is permitted pending the team's clarification of req 24.
    const sources = await CourseOffering.find({ term: source._id }).session(session).lean()
    const existing = await CourseOffering.find({ term: target._id }).session(session).lean()
    const taken = new Map(existing.map((offering) => [String(offering.course), offering]))
    const copied = []
    const skipped = []
    for (const original of sources) {
      const present = taken.get(String(original.course))
      if (present) {
        skipped.push({
          sourceOfferingId: original._id,
          offeringId: present._id,
          course: original.course,
          reason: 'Course already offered in the target term',
        })
        continue
      }
      await findCourse(original.course, session)
      const groups = await Slot.find({ offering: original._id }).session(session).lean()
      if (groups.some((group) => !group.meetings?.length))
        throw new AppError(
          409,
          `Source offering ${original._id} has legacy groups; complete or migrate their meetings before duplication`,
        )
      const offering = new CourseOffering(copiedOffering(original, target._id))
      await offering.save({ session })
      for (const group of [...groups].sort(
        (a, b) =>
          Number(b.slotType === SLOT_TYPES.LECTURE) - Number(a.slotType === SLOT_TYPES.LECTURE),
      ))
        await new Slot(copiedGroup(group, offering._id, target._id)).save({ session })
      copied.push({
        sourceOfferingId: original._id,
        offeringId: offering._id,
        course: original.course,
      })
    }
    const copiedIds = new Set(copied.map((item) => String(item.offeringId)))
    const conflicts = (await termConflicts(target._id, session)).filter((conflict) =>
      conflict.offeringIds.some((offeringId) => copiedIds.has(offeringId)),
    )
    return { sourceTerm: source._id, targetTerm: target._id, copied, skipped, conflicts }
  })
}
async function checkRooms(termId, candidates, exceptIds, session) {
  const existing = await Slot.find({ term: termId, _id: { $nin: exceptIds } })
    .session(session)
    .lean()
  const booked = existing.flatMap((g) =>
    meetingsOf(g).map((meeting) => ({ ...meeting, group: `${g.slotType} group ${g.groupNumber}` })),
  )
  for (const group of candidates)
    for (const meeting of group.meetings) {
      const clash = booked.find(
        (other) =>
          String(other.room).trim().toUpperCase() === meeting.room && overlaps(other, meeting),
      )
      if (clash)
        throw new AppError(
          409,
          `Room ${meeting.room} is already booked on ${DAY_LABELS[meeting.day] ?? meeting.day} at ${formatTime(meeting.startTime)} by ${clash.group}`,
        )
      booked.push({ ...meeting, group: `${group.slotType} group ${group.groupNumber}` })
    }
}
async function references(offering, slotId, session) {
  const query = slotId ? { 'entries.slots': slotId } : { 'entries.offering': offering._id }
  const templates = await ScheduleTemplate.find(query).session(session)
  const schedules = await StudentSchedule.find(query).session(session)
  return { templates, schedules }
}
const templateLabel = (t) => `template ${t.major} ${t.semester} group ${t.studyGroup}`
async function assertRemovable(offering, groups, slotId, session) {
  const { templates, schedules } = await references(offering, slotId, session)
  if (groups.some((g) => g.assignedCount > 0) || schedules.length)
    throw new AppError(
      409,
      "Can't delete: students are assigned or a student schedule uses this offering/group. Move or remove those assignments first",
    )
  if (templates.length)
    throw new AppError(
      409,
      `Can't delete: ${templates.map(templateLabel).join(', ')} uses this ${slotId ? 'group' : 'offering'}`,
    )
}
async function checkScheduleClashes(group, meetings, refs, session) {
  for (const [kind, records] of [
    ['template', refs.templates],
    ['student schedule', refs.schedules],
  ]) {
    for (const record of records) {
      const ids = record.entries
        .flatMap((e) => e.slots)
        .filter((value) => !sameId(value, group._id))
      const others = await Slot.find({ _id: { $in: ids } })
        .session(session)
        .lean()
      const otherMeetings = others.flatMap(meetingsOf)
      if (meetings.some((a) => otherMeetings.some((b) => overlaps(a, b)))) {
        const label = kind === 'template' ? templateLabel(record) : `student schedule ${record._id}`
        throw new AppError(409, `These meetings would create a timetable clash in ${label}`)
      }
    }
  }
}
export async function createOffering(body) {
  objectFields(body, ['course', 'term', 'instructors', 'groups', 'eligibleGroups'])
  id(body.course, 'course')
  id(body.term, 'term')
  const offeringId = await transaction(async (session) => {
    const term = await lockTerm(body.term, session)
    const course = await findCourse(body.course, session)
    if (!course.offeringSeasons.includes(term.season)) {
      fieldError(
        'course',
        'This course is not available in the selected term’s season according to the catalogue',
      )
    }
    if (await CourseOffering.exists({ course: body.course, term: body.term }).session(session))
      throw new AppError(409, 'This course is already offered in this term')
    if (!Array.isArray(body.groups)) fieldError('groups', 'Add the course groups')
    const groups = body.groups.map((group, i) => groupValues(group, course, `groups.${i}.`))
    validateGroupSet(groups, course)
    if (!groups.length) fieldError('groups', 'Add at least one group')
    const offering = new CourseOffering({
      course: course._id,
      term: body.term,
      instructors: instructorValues(body.instructors),
      eligibleGroups: eligibleGroups(course, body.eligibleGroups),
      publicationStatus: PUBLICATION_STATUS.DRAFT,
    })
    await checkRooms(body.term, groups, [], session)
    await offering.save({ session })
    // Save lectures first so the shared model can validate child references.
    for (const group of [...groups].sort(
      (a, b) =>
        Number(b.slotType === SLOT_TYPES.LECTURE) - Number(a.slotType === SLOT_TYPES.LECTURE),
    ))
      await new Slot({ ...group, offering: offering._id, term: body.term, assignedCount: 0 }).save({
        session,
      })
    return offering._id
  })
  return getOffering(String(offeringId))
}
export async function updateOffering(offeringId, body) {
  objectFields(body, ['instructors', 'eligibleGroups'])
  if (body.instructors === undefined && body.eligibleGroups === undefined)
    throw new AppError(400, 'Send instructors or eligible groups to update')
  await transaction(async (session) => {
    const offering = await findOffering(offeringId, session)
    await lockTerm(offering.term, session)
    if (body.instructors !== undefined) offering.instructors = instructorValues(body.instructors)
    if (body.eligibleGroups !== undefined) {
      const course = await findCourse(offering.course, session)
      if (!isElective(course))
        fieldError('eligibleGroups', 'Core courses take their eligible groups from the catalogue')
      const groups = electiveGroups(body.eligibleGroups)
      // Students already scheduled in it keep their place: groups can be added, not removed.
      if (await StudentSchedule.exists({ 'entries.offering': offering._id }).session(session)) {
        const kept = new Set(groups.map((g) => `${g.major}:${g.semester}`))
        if (offering.eligibleGroups.some((g) => !kept.has(`${g.major}:${g.semester}`)))
          fieldError(
            'eligibleGroups',
            'Students are already scheduled in this offering, so eligible groups can only be added',
            409,
          )
      }
      offering.eligibleGroups = groups
    }
    await offering.save({ session })
  })
  return getOffering(offeringId)
}
export async function saveGroup(offeringId, slotId, body) {
  await transaction(async (session) => {
    const offering = await findOffering(offeringId, session)
    await lockTerm(offering.term, session)
    const course = await findCourse(offering.course, session)
    const values = groupValues(body, course)
    let group
    if (slotId) {
      id(slotId, 'group')
      group = await Slot.findOne({ _id: slotId, offering: offering._id }).session(session)
      if (!group) throw new AppError(404, 'Group not found in this offering')
      const refs = await references(offering, slotId, session)
      const used = group.assignedCount > 0 || refs.templates.length || refs.schedules.length
      if (
        used &&
        (group.slotType !== values.slotType ||
          group.groupNumber !== values.groupNumber ||
          group.lectureGroup !== values.lectureGroup)
      )
        throw new AppError(409, 'A used group cannot change its type, number or lecture group')
      if (
        group.slotType === SLOT_TYPES.LECTURE &&
        (values.slotType !== group.slotType || values.groupNumber !== group.groupNumber)
      )
        await assertNoChildren(offering._id, group.groupNumber, session)
      if (values.maxCapacity < group.assignedCount)
        fieldError(
          'maxCapacity',
          `Capacity cannot be below ${group.assignedCount} assigned students`,
          409,
        )
      const timetable = (meetings) =>
        JSON.stringify(
          meetings
            .map((m) => `${m.day}/${m.startTime}/${m.endTime}/${m.frequency}/${m.weeks ?? ''}`)
            .sort(),
        )
      if (timetable(meetingsOf(group)) !== timetable(values.meetings)) {
        await checkScheduleClashes(group, values.meetings, refs, session)
      }
      group.set({ ...values, lectureGroup: values.lectureGroup })
    } else
      group = new Slot({ ...values, offering: offering._id, term: offering.term, assignedCount: 0 })
    const siblings = await Slot.find({ offering: offering._id, _id: { $ne: group._id } })
      .session(session)
      .lean()
    validateGroupSet(
      [...siblings, values],
      course,
      offering.publicationStatus === PUBLICATION_STATUS.PUBLISHED,
    )
    await checkRooms(offering.term, [values], [group._id], session)
    await group.save({ session })
    // A lecture edit must also validate its children against the updated meetings.
    if (group.slotType === SLOT_TYPES.LECTURE) {
      const children = await Slot.find({
        offering: offering._id,
        slotType: { $ne: SLOT_TYPES.LECTURE },
        lectureGroup: group.groupNumber,
      }).session(session)
      for (const child of children) await child.validate()
    }
  })
  return getOffering(offeringId)
}
async function assertNoChildren(offeringId, lectureGroup, session) {
  if (
    await Slot.exists({
      offering: offeringId,
      slotType: { $ne: SLOT_TYPES.LECTURE },
      lectureGroup,
    }).session(session)
  )
    throw new AppError(
      409,
      `Lecture group ${lectureGroup} still has tutorial or lab groups. Move or remove them first`,
    )
}
export async function deleteGroup(offeringId, slotId) {
  id(slotId, 'group')
  await transaction(async (session) => {
    const offering = await findOffering(offeringId, session)
    await lockTerm(offering.term, session)
    const group = await Slot.findOne({ _id: slotId, offering: offering._id }).session(session)
    if (!group) throw new AppError(404, 'Group not found in this offering')
    if (group.slotType === SLOT_TYPES.LECTURE)
      await assertNoChildren(offering._id, group.groupNumber, session)
    await assertRemovable(offering, [group], slotId, session)
    if (offering.publicationStatus === PUBLICATION_STATUS.PUBLISHED) {
      const course = await findCourse(offering.course, session)
      const remaining = await Slot.find({ offering: offering._id, _id: { $ne: group._id } })
        .session(session)
        .lean()
      try {
        validateGroupSet(remaining, course)
      } catch {
        throw new AppError(409, 'Unpublish the offering before removing its last required group')
      }
    }
    await group.deleteOne({ session })
  })
  return getOffering(offeringId)
}
export async function deleteOffering(offeringId) {
  await transaction(async (session) => {
    const offering = await findOffering(offeringId, session)
    await lockTerm(offering.term, session)
    const groups = await Slot.find({ offering: offering._id }).session(session)
    await assertRemovable(offering, groups, null, session)
    await Slot.deleteMany({ offering: offering._id }, { session })
    await offering.deleteOne({ session })
  })
}
export async function setPublication(offeringId, body) {
  objectFields(body, ['publicationStatus'])
  if (!Object.values(PUBLICATION_STATUS).includes(body.publicationStatus))
    fieldError('publicationStatus', 'Choose draft or published')
  await transaction(async (session) => {
    const offering = await findOffering(offeringId, session)
    await lockTerm(offering.term, session)
    if (body.publicationStatus === PUBLICATION_STATUS.DRAFT) {
      if (await StudentSchedule.exists({ 'entries.offering': offering._id }).session(session))
        throw new AppError(409, "Can't unpublish: a student schedule uses this offering")
    } else {
      const course = await findCourse(offering.course, session)
      if (isElective(course)) electiveGroups(offering.eligibleGroups)
      else eligibleGroups(course)
      offering.instructors = instructorValues(offering.instructors)
      const groups = await Slot.find({ offering: offering._id }).session(session).lean()
      for (const group of groups) {
        if (!group.meetings?.length)
          throw new AppError(
            409,
            'This offering has legacy groups. Migrate or complete their meetings before publishing',
          )
        groupValues(
          {
            slotType: group.slotType,
            groupNumber: group.groupNumber,
            ...(group.lectureGroup != null ? { lectureGroup: group.lectureGroup } : {}),
            maxCapacity: group.maxCapacity,
            meetings: group.meetings,
          },
          course,
        )
      }
      for (const group of groups) {
        const doc = Slot.hydrate(group)
        doc.$session(session)
        await doc.validate()
      }
      validateGroupSet(groups, course)
      if (!groups.length) throw new AppError(400, 'Add groups before publishing')
      await checkRooms(
        offering.term,
        groups,
        groups.map((g) => g._id),
        session,
      )
      const conflicts = await conflictsForOffering(offering, session)
      if (conflicts.length) throw new AppError(409, conflicts[0].message, conflicts)
      offering.publishedAt ??= new Date()
    }
    offering.publicationStatus = body.publicationStatus
    await offering.save({ session })
  })
  return getOffering(offeringId)
}
