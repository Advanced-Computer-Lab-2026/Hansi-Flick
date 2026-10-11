import assert from 'node:assert/strict'
import test from 'node:test'
import mongoose from 'mongoose'
import Slot from '../models/slot.model.js'
import {
  DAYS,
  MAJORS,
  MEETING_FREQUENCIES,
  MEETING_WEEKS,
  SLOT_TYPES,
  TIME_SLOTS,
  meetingsClash,
} from '../constants/index.js'
import {
  eligibleGroups,
  groupValues,
  instructorValues,
  validateGroupSet,
} from './offerings.service.js'

const course = {
  lectureHours: 3,
  tutorialHours: 2,
  labHours: 0,
  curriculum: [{ major: MAJORS.CSEN, semester: 7 }],
}
const meeting = (frequency, day = DAYS.SUNDAY) => ({
  day,
  startTime: TIME_SLOTS[0].startTime,
  endTime: TIME_SLOTS[0].endTime,
  room: ' c7.201 ',
  frequency,
  ...(frequency === MEETING_FREQUENCIES.BIWEEKLY ? { weeks: MEETING_WEEKS.ODD } : {}),
})
const valid = () => ({
  slotType: SLOT_TYPES.LECTURE,
  groupNumber: 1,
  maxCapacity: 20,
  meetings: [
    meeting(MEETING_FREQUENCIES.WEEKLY),
    meeting(MEETING_FREQUENCIES.BIWEEKLY, DAYS.TUESDAY),
  ],
})

test('explicit weekly and odd-week meetings pass service and model validation', async () => {
  const values = groupValues(valid(), course)
  assert.equal(values.meetings[0].room, 'C7.201')
  const slot = new Slot({
    ...values,
    term: new mongoose.Types.ObjectId(),
    offering: new mongoose.Types.ObjectId(),
    assignedCount: 4,
  })
  await slot.validate()
  assert.equal(slot.remainingCapacity, 16)
})
test('curriculum hours suggest but do not restrict meeting counts or frequency', () => {
  const value = valid()
  value.meetings = [DAYS.SUNDAY, DAYS.TUESDAY, DAYS.THURSDAY].map((day) =>
    meeting(MEETING_FREQUENCIES.BIWEEKLY, day),
  )
  assert.equal(groupValues(value, course).meetings.length, 3)
  value.meetings = [meeting(MEETING_FREQUENCIES.WEEKLY)]
  assert.equal(groupValues(value, course).meetings.length, 1)
})
test('reject missing meetings, overlap, arbitrary times, fractional capacity and protected fields', () => {
  assert.throws(() => groupValues({ ...valid(), meetings: [] }, course), /required meetings/)
  assert.throws(
    () =>
      groupValues(
        {
          ...valid(),
          meetings: [meeting(MEETING_FREQUENCIES.WEEKLY), meeting(MEETING_FREQUENCIES.BIWEEKLY)],
        },
        course,
      ),
    /overlap/,
  )
  const times = valid()
  times.meetings[0].startTime = '09:00'
  assert.throws(() => groupValues(times, course), /five daily/)
  assert.throws(() => groupValues({ ...valid(), maxCapacity: 1.5 }, course), /whole number/)
  assert.throws(() => groupValues({ ...valid(), assignedCount: 0 }, course), /cannot be supplied/)
  assert.throws(
    () => groupValues({ ...valid(), slotType: SLOT_TYPES.LAB }, course),
    /supported hours/,
  )
})
test('group numbers are unique per type and required types cannot be omitted', () => {
  assert.throws(() => validateGroupSet([valid(), valid()], course), /unique/)
  assert.throws(() => validateGroupSet([valid()], course), /tutorial/)
  assert.doesNotThrow(() =>
    validateGroupSet([valid(), { ...valid(), slotType: SLOT_TYPES.TUTORIAL }], course),
  )
})
test('eligibility derives from curriculum; names and fixed semester placements are required', () => {
  assert.deepEqual(eligibleGroups(course), [{ major: MAJORS.CSEN, semester: 7 }])
  assert.throws(
    () => eligibleGroups({ curriculum: [{ major: MAJORS.CSEN, semester: null }] }),
    /fixed/,
  )
  assert.deepEqual(instructorValues([' Dr. Test ']), ['Dr. Test'])
  assert.throws(() => instructorValues([]), /at least one/)
  assert.throws(() => instructorValues(['A', ' a ']), /only once/)
})

test('odd/even weeks alternate; weekly meetings clash with either', () => {
  const odd = meeting(MEETING_FREQUENCIES.BIWEEKLY)
  const even = { ...odd, weeks: MEETING_WEEKS.EVEN }
  assert.equal(meetingsClash(odd, even), false)
  assert.equal(meetingsClash(odd, odd), true)
  assert.equal(meetingsClash(meeting(MEETING_FREQUENCIES.WEEKLY), even), true)
  assert.doesNotThrow(() => groupValues({ ...valid(), meetings: [odd, even] }, course))
  assert.throws(
    () => groupValues({ ...valid(), meetings: [{ ...odd, weeks: undefined }] }, course),
    /odd or even/,
  )
})

test('tutorials require positive lecture-group numbers; lectures cannot have parents', () => {
  const tutorial = { ...valid(), slotType: SLOT_TYPES.TUTORIAL }
  assert.throws(() => groupValues(tutorial, course), /lecture group/)
  assert.throws(() => groupValues({ ...tutorial, lectureGroup: 1.5 }, course), /lecture group/)
  assert.equal(groupValues({ ...tutorial, lectureGroup: 2 }, course).lectureGroup, 2)
  assert.throws(() => groupValues({ ...valid(), lectureGroup: 1 }, course), /Only tutorial/)
})

test('shared model validates lecture links, clashes and tutorial/lab pairing', async (t) => {
  let others = [
    {
      slotType: SLOT_TYPES.LECTURE,
      groupNumber: 1,
      meetings: [meeting(MEETING_FREQUENCIES.WEEKLY)],
    },
  ]
  t.mock.method(Slot, 'find', () => ({
    select() {
      return this
    },
    session() {
      return this
    },
    async lean() {
      return others
    },
  }))
  const tutorial = (overrides = {}) =>
    new Slot({
      ...valid(),
      slotType: SLOT_TYPES.TUTORIAL,
      lectureGroup: 1,
      meetings: [meeting(MEETING_FREQUENCIES.WEEKLY, DAYS.THURSDAY)],
      term: new mongoose.Types.ObjectId(),
      offering: new mongoose.Types.ObjectId(),
      ...overrides,
    })
  await tutorial().validate()
  await assert.rejects(tutorial({ lectureGroup: 2 }).validate(), /no lecture group 2/)
  await assert.rejects(
    tutorial({ meetings: [meeting(MEETING_FREQUENCIES.WEEKLY)] }).validate(),
    /overlaps lecture/,
  )
  others.push({ slotType: SLOT_TYPES.LAB, groupNumber: 1, lectureGroup: 2, meetings: [] })
  await assert.rejects(tutorial().validate(), /must too/)
  others = []
  await tutorial({ lectureGroup: 3 }).validate() // No lectures: retain the batch number.
})
