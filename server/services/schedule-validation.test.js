import assert from 'node:assert/strict'
import test from 'node:test'
import {
  COURSE_RECORD_STATUS,
  COURSE_TYPES,
  DAYS,
  EXTRA_HOURS_DECISION,
  MAJORS,
  MEETING_FREQUENCIES,
  MEETING_WEEKS,
  PUBLICATION_STATUS,
  REQUEST_DECISION,
  SETTLEMENT_STATUS,
  SLOT_CHANGE_STATUS,
  SLOT_TYPES,
  TIME_SLOTS,
} from '../constants/index.js'
import { validateAdvisingSchedule } from './schedule-validation.service.js'

function fixture() {
  const course = {
    _id: 'course',
    code: 'CSEN 301',
    creditHours: 6,
    courseType: COURSE_TYPES.CORE,
    lectureHours: 2,
    tutorialHours: 2,
    labHours: 2,
    curriculum: [{ major: MAJORS.CSEN, semester: 3 }],
    prerequisites: [],
    offeringSeasons: ['winter'],
  }
  const offering = {
    _id: 'offering',
    course: 'course',
    term: 'term',
    publicationStatus: PUBLICATION_STATUS.PUBLISHED,
  }
  const slots = Object.values(SLOT_TYPES).map((slotType, i) => ({
    _id: `slot-${i}`,
    offering: 'offering',
    term: 'term',
    slotType,
    groupNumber: 1,
    ...(slotType !== SLOT_TYPES.LECTURE ? { lectureGroup: 1 } : {}),
    maxCapacity: 1,
    assignedCount: 1,
    meetings: [
      {
        day: DAYS.SUNDAY,
        ...TIME_SLOTS[i],
        room: `C7.${i}`,
        frequency: MEETING_FREQUENCIES.WEEKLY,
      },
    ],
  }))
  return {
    student: { major: MAJORS.CSEN, currentSemester: 5, gpa: 2 },
    term: { _id: 'term', season: 'winter' },
    schedule: {},
    entries: [{ course, offering, slots, isMandatory: true }],
    catalogue: [course],
    termOfferings: [offering],
    records: [{ course, status: COURSE_RECORD_STATUS.FAILED }],
    slotUsage: new Map(slots.map((slot) => [slot._id, 1])),
  }
}
const codes = (result) => result.issues.map((issue) => issue.code)

test('complete schedule at assigned capacity is valid and does not require another seat', () => {
  const f = fixture(),
    result = validateAdvisingSchedule(f)
  assert.deepEqual(result.issues, [])
  assert.equal(result.validForReview, true)
  assert.equal(result.validForProcessing, true)
  assert.deepEqual(result.credits, { selected: 6, allowed: 30, extra: 0, remaining: 24 })
})

test('collect missing mandatory courses, required slots, prerequisites, publication and credit issues together', () => {
  const f = fixture()
  f.records.push({
    course: { _id: 'other', code: 'MATH 203' },
    status: COURSE_RECORD_STATUS.UNATTENDED,
  })
  f.termOfferings.push({ course: 'other', publicationStatus: PUBLICATION_STATUS.PUBLISHED })
  f.entries[0].course.prerequisites = ['missing']
  f.entries[0].course.creditHours = 40
  f.entries[0].offering.publicationStatus = PUBLICATION_STATUS.DRAFT
  f.entries[0].slots = []
  const result = validateAdvisingSchedule(f)
  for (const code of [
    'missingMandatory',
    'requiredSlot',
    'prerequisite',
    'unpublished',
    'creditLimit',
  ])
    assert.ok(codes(result).includes(code), code)
})

test('failed and unattended courses without a published term offering do not block processing', () => {
  const f = fixture()
  f.records.push(
    {
      course: { _id: 'spring', code: 'CSEN 602', offeringSeasons: ['spring'] },
      status: COURSE_RECORD_STATUS.FAILED,
    },
    { course: { _id: 'unpublished', code: 'CSEN 604' }, status: COURSE_RECORD_STATUS.UNATTENDED },
  )
  const offering = { course: 'unpublished', publicationStatus: PUBLICATION_STATUS.DRAFT }
  f.termOfferings.push(offering)
  assert.equal(validateAdvisingSchedule(f).validForProcessing, true)
  offering.publicationStatus = PUBLICATION_STATUS.PUBLISHED
  assert.deepEqual(
    validateAdvisingSchedule(f).issues.map(({ code, courseCode }) => [code, courseCode]),
    [['missingMandatory', 'CSEN 604']],
  )
})

test('approved removals and later passes resolve historical mandatory evidence', () => {
  const f = fixture()
  f.records.push({
    course: { _id: 'other', code: 'MATH 203' },
    status: COURSE_RECORD_STATUS.UNATTENDED,
  })
  f.termOfferings.push({ course: 'other', publicationStatus: PUBLICATION_STATUS.PUBLISHED })
  f.removals = [{ course: 'other', status: REQUEST_DECISION.APPROVED }]
  assert.equal(codes(validateAdvisingSchedule(f)).includes('missingMandatory'), false)
  f.removals = []
  f.records.push({
    course: { _id: 'other', code: 'MATH 203' },
    status: COURSE_RECORD_STATUS.PASSED,
  })
  assert.equal(codes(validateAdvisingSchedule(f)).includes('missingMandatory'), false)
})

test('check slot ownership, duplicates, counters, group linkage and missing meetings', () => {
  const f = fixture()
  f.entries[0].slots[0].offering = 'wrong'
  f.entries[0].slots[0].assignedCount = 2
  f.entries[0].slots[1].lectureGroup = 2
  f.entries[0].slots[2].meetings = []
  f.entries[0].slots.push(f.entries[0].slots[0])
  const result = codes(validateAdvisingSchedule(f))
  for (const code of ['foreignSlot', 'duplicateSlot', 'capacity', 'groupLink', 'missingMeetings'])
    assert.ok(result.includes(code), code)
})

test('biweekly parity is respected and weekly meetings clash with either parity', () => {
  const f = fixture(),
    slots = f.entries[0].slots
  slots[0].meetings[0] = {
    ...slots[0].meetings[0],
    frequency: MEETING_FREQUENCIES.BIWEEKLY,
    weeks: MEETING_WEEKS.ODD,
  }
  slots[1].meetings[0] = { ...slots[0].meetings[0], weeks: MEETING_WEEKS.EVEN }
  assert.equal(codes(validateAdvisingSchedule(f)).includes('clash'), false)
  slots[1].meetings[0] = {
    ...slots[1].meetings[0],
    frequency: MEETING_FREQUENCIES.WEEKLY,
    weeks: undefined,
  }
  assert.equal(codes(validateAdvisingSchedule(f)).includes('clash'), true)
})

test('pending requests and unsettled approvals block processing and remain visible before review', () => {
  const f = fixture()
  f.slotRequests = [{ status: SLOT_CHANGE_STATUS.PENDING }]
  f.removals = [{ status: REQUEST_DECISION.PENDING }]
  f.extraRequests = [
    {
      _id: 'extra',
      reference: 'EH-test',
      decision: EXTRA_HOURS_DECISION.APPROVED,
      settlementStatus: SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE,
      items: [],
    },
  ]
  const result = validateAdvisingSchedule(f)
  assert.equal(result.validForReview, true)
  assert.equal(result.validForProcessing, false)
  for (const code of ['pendingSlotChange', 'mandatoryApproval', 'paymentChoice'])
    assert.ok(codes(result).includes(code))
})

test('extra hours require settled course-specific activation, never an approval alone', () => {
  const f = fixture()
  f.entries[0].course.creditHours = 34
  f.entries[0].extraHoursRequest = 'extra'
  f.extraRequests = [
    {
      _id: 'extra',
      reference: 'EH-test',
      decision: EXTRA_HOURS_DECISION.APPROVED,
      settlementStatus: SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE,
      items: [{ course: 'course', creditHours: 4 }],
    },
  ]
  assert.ok(codes(validateAdvisingSchedule(f)).includes('inactiveExtraCourse'))
  f.extraRequests[0].settlementStatus = SETTLEMENT_STATUS.DEFERRED_TO_NEXT_INSTALLMENT
  assert.equal(validateAdvisingSchedule(f).validForProcessing, true)
  f.student.gpa = 3.7
  const reduced = validateAdvisingSchedule(f)
  assert.equal(reduced.credits.allowed, 23)
  assert.equal(reduced.credits.extra, 0)
  assert.ok(codes(reduced).includes('creditLimit'))
})

test('missing references and unknown allowance are issues rather than crashes', () => {
  const f = fixture()
  f.student.gpa = undefined
  f.entries.push({ course: null, slots: [], offering: null })
  f.entries[0].slots.push(null)
  f.records.push({ course: null, status: COURSE_RECORD_STATUS.FAILED })
  const result = validateAdvisingSchedule(f)
  for (const code of ['missingAcademicCourse', 'missingCourse', 'missingSlot', 'unknownAllowance'])
    assert.ok(codes(result).includes(code))
})
