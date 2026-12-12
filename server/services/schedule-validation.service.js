import {
  COURSE_RECORD_STATUS,
  COURSE_TYPES,
  DAYS,
  EXTRA_HOURS_DECISION,
  MAJORS,
  MAX_TOTAL_CREDIT_HOURS,
  MEETING_FREQUENCIES,
  MEETING_WEEKS,
  PUBLICATION_STATUS,
  REQUEST_DECISION,
  SETTLEMENT_STATUS,
  SLOT_CHANGE_STATUS,
  SLOT_TYPES,
  TIME_SLOTS,
  meetingsClash,
} from '../constants/index.js'
import {
  BACHELOR_ELIGIBILITY,
  getAllowance,
  getBachelorEligibility,
  getProbation,
} from './advising-details.service.js'
import { EXTRA_HOURS_EXCLUDED, notOfferedReason } from './mandatory-courses.service.js'

const idOf = (value) => String(value?._id ?? value)
const requiredTypes = {
  [SLOT_TYPES.LECTURE]: 'lectureHours',
  [SLOT_TYPES.TUTORIAL]: 'tutorialHours',
  [SLOT_TYPES.LAB]: 'labHours',
}
const activeSettlements = [SETTLEMENT_STATUS.PAID, SETTLEMENT_STATUS.DEFERRED_TO_NEXT_INSTALLMENT]

// Req 79: collect all issues rather than throwing on the first invalid field.
// Context is read afresh within each transition transaction.
export function validateAdvisingSchedule({
  student,
  term,
  schedule,
  entries,
  termOfferings,
  records,
  removals = [],
  extraRequests = [],
  slotRequests = [],
  // The semester the student will be in during `term` (term-semester.js); the
  // builder offers that semester's courses, so the check matches it.
  termSemester = student.currentSemester,
  slotUsage = new Map(),
  catalogue = [],
}) {
  const issues = []
  const add = (code, message, courseCode = null, stage = 'review') =>
    issues.push({ code, message, courseCode, stage })
  const passed = new Set(
    records
      .filter((record) => record.status === COURSE_RECORD_STATUS.PASSED && record.course)
      .map((record) => idOf(record.course)),
  )
  const waived = new Set(
    removals
      .filter((request) => request.status === REQUEST_DECISION.APPROVED)
      .map((request) => idOf(request.course)),
  )
  const offeringByCourse = new Map(
    termOfferings.map((offering) => [idOf(offering.course), offering]),
  )
  // Mohy's rule C5: a course in a pending or approved extra-hours request is handled
  // there, so it isn't also mandatory.
  const inExtraHours = new Set(
    extraRequests
      .filter((request) => EXTRA_HOURS_EXCLUDED.includes(request.decision))
      .flatMap((request) => (request.items ?? []).map((item) => idOf(item.course))),
  )
  const mandatory = new Map()
  for (const record of records) {
    if (!record.course) {
      add('missingAcademicCourse', 'An academic record references a missing catalogue course')
      continue
    }
    if (
      [COURSE_RECORD_STATUS.FAILED, COURSE_RECORD_STATUS.UNATTENDED].includes(record.status) &&
      !passed.has(idOf(record.course)) &&
      !waived.has(idOf(record.course)) &&
      !inExtraHours.has(idOf(record.course)) &&
      !notOfferedReason({
        course: record.course,
        offering: offeringByCourse.get(idOf(record.course)),
        termSeason: term.season,
      })
    )
      mandatory.set(idOf(record.course), record.course.code ?? 'Mandatory course')
  }
  const selectedIds = new Set(
    entries.filter((entry) => entry.course).map((entry) => idOf(entry.course)),
  )
  for (const [key, code] of mandatory)
    if (!selectedIds.has(key))
      add('missingMandatory', `${code} is mandatory but is not selected`, code)
  if (!entries.length && !schedule.bachelorProject)
    add('emptySchedule', 'Select courses before marking the schedule ready')
  const seenCourses = new Set(),
    seenSlots = new Set(),
    meetings = []
  let selected = 0
  for (const entry of entries) {
    const { course, offering } = entry
    if (!course) {
      add('missingCourse', 'A selected course is missing from the catalogue')
      continue
    }
    const code = course.code
    if (seenCourses.has(idOf(course)))
      add('duplicateCourse', `${code} is selected more than once`, code)
    else {
      selected += Number.isFinite(course.creditHours) ? course.creditHours : 0
      seenCourses.add(idOf(course))
    }
    if (!Number.isFinite(course.creditHours) || course.creditHours < 0)
      add('invalidHours', `${code} has invalid credit hours`, code)
    if (passed.has(idOf(course))) add('completedCourse', `${code} has already been passed`, code)
    if (!offering || idOf(offering.course) !== idOf(course) || idOf(offering.term) !== idOf(term))
      add('invalidOffering', `${code} has no matching offering in this term`, code)
    else if (offering.publicationStatus !== PUBLICATION_STATUS.PUBLISHED)
      add('unpublished', `${code} is not published`, code)
    if (!course.offeringSeasons?.includes(term.season))
      add('season', `${code} is not available in this season`, code)
    const placement = course.curriculum?.find((item) => item.major === student.major)
    if (
      ![MAJORS.CSEN, MAJORS.DMET].includes(student.major) ||
      !placement ||
      (course.courseType === COURSE_TYPES.ELECTIVE
        ? termSemester < 9
        : !Number.isInteger(placement.semester) || placement.semester > termSemester)
    )
      add('progression', `${code} does not match the student’s major or semester progression`, code)
    for (const prerequisite of course.prerequisites ?? [])
      if (!passed.has(idOf(prerequisite))) {
        const name =
          catalogue.find((item) => idOf(item) === idOf(prerequisite))?.code ?? 'A prerequisite'
        add('prerequisite', `${name} must be passed before ${code}`, code)
      }
    const slots = entry.slots.filter(Boolean)
    if (slots.length !== entry.slots.length)
      add('missingSlot', `${code} references an unavailable assigned slot`, code)
    for (const [type, hours] of Object.entries(requiredTypes)) {
      const count = slots.filter((slot) => slot.slotType === type).length
      if (course[hours] > 0 && count !== 1)
        add('requiredSlot', `${code} needs exactly one ${type} group (${count} selected)`, code)
      if (!(course[hours] > 0) && count)
        add('unexpectedSlot', `${code} does not require a ${type} group`, code)
    }
    const lecture = slots.find((slot) => slot.slotType === SLOT_TYPES.LECTURE)
    const tutorial = slots.find((slot) => slot.slotType === SLOT_TYPES.TUTORIAL)
    const lab = slots.find((slot) => slot.slotType === SLOT_TYPES.LAB)
    if (
      tutorial &&
      lab &&
      (tutorial.groupNumber !== lab.groupNumber || tutorial.lectureGroup !== lab.lectureGroup)
    )
      add('groupLink', `${code} tutorial and lab must be matching groups`, code)
    for (const slot of slots) {
      if (seenSlots.has(idOf(slot)))
        add('duplicateSlot', `${code} contains a duplicate slot assignment`, code)
      seenSlots.add(idOf(slot))
      if (
        !Object.values(SLOT_TYPES).includes(slot.slotType) ||
        !offering ||
        idOf(slot.offering) !== idOf(offering) ||
        idOf(slot.term) !== idOf(term)
      )
        add('foreignSlot', `${code} has a slot from another course or term`, code)
      if (!Number.isInteger(slot.groupNumber) || slot.groupNumber < 1)
        add('groupNumber', `${code} has an invalid group number`, code)
      if (
        slot.slotType !== SLOT_TYPES.LECTURE &&
        (slot.lectureGroup == null || (lecture && slot.lectureGroup !== lecture.groupNumber))
      )
        add('groupLink', `${code} ${slot.slotType} does not match its lecture group`, code)
      if (
        !Number.isInteger(slot.assignedCount) ||
        !Number.isInteger(slot.maxCapacity) ||
        slot.assignedCount < 1 ||
        slot.assignedCount > slot.maxCapacity ||
        slot.assignedCount !== (slotUsage.get(idOf(slot)) ?? 0)
      )
        add(
          'capacity',
          `${code} ${slot.slotType} group ${slot.groupNumber} has an invalid capacity or assigned-student count`,
          code,
        )
      if (!slot.meetings?.length)
        add('missingMeetings', `${code} ${slot.slotType} has no complete meeting information`, code)
      for (const meeting of slot.meetings ?? []) {
        const valid =
          Object.values(DAYS).includes(meeting.day) &&
          TIME_SLOTS.some(
            (time) => time.startTime === meeting.startTime && time.endTime === meeting.endTime,
          ) &&
          typeof meeting.room === 'string' &&
          meeting.room.trim() &&
          Object.values(MEETING_FREQUENCIES).includes(meeting.frequency) &&
          (meeting.frequency === MEETING_FREQUENCIES.BIWEEKLY
            ? Object.values(MEETING_WEEKS).includes(meeting.weeks)
            : meeting.weeks == null)
        if (!valid)
          add('invalidMeeting', `${code} ${slot.slotType} contains an invalid meeting`, code)
        else meetings.push({ meeting, code, slotId: idOf(slot) })
      }
    }
  }
  for (let i = 0; i < meetings.length; i += 1)
    for (let j = i + 1; j < meetings.length; j += 1)
      if (meetingsClash(meetings[i].meeting, meetings[j].meeting))
        add(
          'clash',
          `${meetings[i].code} and ${meetings[j].code} have overlapping meetings`,
          meetings[i].code,
        )

  const allowance = getAllowance(student.currentSemester, student.gpa)
  const probation = getProbation(student.currentSemester, student.gpa).probation
  if (allowance.allowance == null || probation === null)
    add(
      'unknownAllowance',
      'Record a supported semester and GPA to determine the allowed credit hours',
    )
  const active = new Map()
  for (const request of extraRequests) {
    const isActive =
      request.decision === EXTRA_HOURS_DECISION.APPROVED &&
      activeSettlements.includes(request.settlementStatus)
    if (request.decision === EXTRA_HOURS_DECISION.PENDING)
      add(
        'extraApproval',
        `Extra-hours request ${request.reference} is awaiting a decision`,
        null,
        'process',
      )
    if (request.decision === EXTRA_HOURS_DECISION.APPROVED && !isActive) {
      if (
        ![SETTLEMENT_STATUS.REFUNDED, SETTLEMENT_STATUS.CANCELLED].includes(
          request.settlementStatus,
        )
      )
        add(
          'paymentChoice',
          `Extra-hours request ${request.reference} needs a completed payment or confirmed installment choice`,
          null,
          'process',
        )
    }
    if (isActive && probation === false)
      for (const item of request.items) {
        if (
          !active.has(idOf(item.course)) ||
          active.get(idOf(item.course)).hours < item.creditHours
        )
          active.set(idOf(item.course), {
            hours: item.creditHours,
            requestId: idOf(request),
            project: request.withBachelorProject,
          })
      }
  }
  for (const entry of entries)
    if (
      entry.extraHoursRequest &&
      (!active.has(idOf(entry.course)) ||
        !extraRequests.some(
          (request) =>
            idOf(request) === idOf(entry.extraHoursRequest) &&
            request.decision === EXTRA_HOURS_DECISION.APPROVED &&
            activeSettlements.includes(request.settlementStatus) &&
            request.items.some((item) => idOf(item.course) === idOf(entry.course)),
        ))
    )
      add(
        'inactiveExtraCourse',
        `${entry.course?.code ?? 'A selected course'} has extra hours that are not active`,
        entry.course?.code,
      )
  const extra =
    probation === false && allowance.allowance != null
      ? Math.min(
          [...active.values()].reduce((sum, item) => sum + item.hours, 0),
          Math.max(0, MAX_TOTAL_CREDIT_HOURS - allowance.allowance),
        )
      : 0
  const baseSelected = entries
    .filter((entry) => entry.course && !active.has(idOf(entry.course)))
    .reduce((sum, entry) => sum + (entry.course.creditHours ?? 0), 0)
  if (
    allowance.allowance != null &&
    (selected > allowance.allowance + extra ||
      baseSelected > allowance.allowance ||
      selected > MAX_TOTAL_CREDIT_HOURS)
  )
    add(
      'creditLimit',
      'Selected courses exceed the allowed or activated course-specific extra hours',
    )
  if (schedule.bachelorProject) {
    const eligibility = getBachelorEligibility({
      major: student.major,
      records,
      courses: catalogue,
    })
    if (eligibility.status !== BACHELOR_ELIGIBILITY.ELIGIBLE)
      add('bachelorEligibility', 'The student is not eligible for the bachelor project')
    if (
      entries.length > 4 ||
      entries.some(
        (entry) =>
          ![COURSE_TYPES.CORE, COURSE_TYPES.HUMA].includes(entry.course?.courseType) ||
          !active.get(idOf(entry.course))?.project,
      ) ||
      entries.filter((entry) => entry.course?.courseType === COURSE_TYPES.CORE).length > 2 ||
      entries.filter((entry) => entry.course?.courseType === COURSE_TYPES.HUMA).length > 2
    )
      add(
        'bachelorCourses',
        'With the bachelor project, select at most two core and two humanities courses with activated project extra hours',
      )
  }
  for (const request of removals)
    if (request.status === REQUEST_DECISION.PENDING)
      add(
        'mandatoryApproval',
        'A mandatory-course removal request is awaiting a decision',
        null,
        'process',
      )
  for (const request of slotRequests)
    if (request.status === SLOT_CHANGE_STATUS.PENDING)
      add('pendingSlotChange', 'A slot-change request is pending', null, 'process')
  return {
    issues,
    validForReview: !issues.some((issue) => issue.stage === 'review'),
    validForProcessing: issues.length === 0,
    credits: {
      selected,
      allowed: allowance.allowance,
      extra,
      remaining: allowance.allowance == null ? null : allowance.allowance + extra - selected,
    },
  }
}
