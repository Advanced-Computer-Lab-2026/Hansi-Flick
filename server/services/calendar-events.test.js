import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DAYS, MEETING_FREQUENCIES, MEETING_WEEKS, SLOT_TYPES } from '../constants/index.js'
import { buildCalendarEvents, cairoDay, firstMeetingDay } from './calendar-events.js'

// Owner: Goda (req 116).

// Teaching runs Sunday 4 Oct 2026 to Thursday 7 Jan 2027 (Cairo). 00:30 Cairo on
// 4 Oct is still 3 Oct in UTC, so this also checks the Cairo day is used.
const term = {
  teachingStart: new Date('2026-10-03T21:30:00Z'),
  teachingEnd: new Date('2027-01-07T10:00:00Z'),
}
const weekly = (day) => ({ day, startTime: '10:00', endTime: '11:30', room: 'H12' })
const biweekly = (day, weeks) => ({
  ...weekly(day),
  frequency: MEETING_FREQUENCIES.BIWEEKLY,
  weeks,
})
const iso = (day) => day.toISOString().slice(0, 10)

test('uses the Cairo calendar day, not the UTC one', () => {
  assert.equal(iso(cairoDay(term.teachingStart)), '2026-10-04')
})

test('a weekly meeting starts on its first day on or after teaching starts', () => {
  // Week 1 is Sat 3 Oct - Thu 8 Oct; teaching starts Sunday 4 Oct.
  assert.equal(
    iso(firstMeetingDay(weekly(DAYS.SUNDAY), term.teachingStart, term.teachingEnd)),
    '2026-10-04',
  )
  assert.equal(
    iso(firstMeetingDay(weekly(DAYS.TUESDAY), term.teachingStart, term.teachingEnd)),
    '2026-10-06',
  )
  // Saturday 3 Oct is before teaching starts, so the first Saturday is 10 Oct.
  assert.equal(
    iso(firstMeetingDay(weekly(DAYS.SATURDAY), term.teachingStart, term.teachingEnd)),
    '2026-10-10',
  )
})

test('every-other-week meetings follow odd and even GUC weeks', () => {
  const start = term.teachingStart
  const end = term.teachingEnd
  // Monday 5 Oct is in week 1 (odd); Monday 12 Oct is in week 2 (even).
  assert.equal(
    iso(firstMeetingDay(biweekly(DAYS.MONDAY, MEETING_WEEKS.ODD), start, end)),
    '2026-10-05',
  )
  assert.equal(
    iso(firstMeetingDay(biweekly(DAYS.MONDAY, MEETING_WEEKS.EVEN), start, end)),
    '2026-10-12',
  )
  // Saturday 3 Oct (week 1) is before teaching, so the first odd Saturday is 17 Oct (week 3).
  assert.equal(
    iso(firstMeetingDay(biweekly(DAYS.SATURDAY, MEETING_WEEKS.ODD), start, end)),
    '2026-10-17',
  )
  assert.equal(
    iso(firstMeetingDay(biweekly(DAYS.SATURDAY, MEETING_WEEKS.EVEN), start, end)),
    '2026-10-10',
  )
})

test('a meeting that never falls in the teaching period is skipped', () => {
  const short = {
    teachingStart: new Date('2026-10-04T08:00:00Z'),
    teachingEnd: new Date('2026-10-05T08:00:00Z'),
  }
  assert.equal(
    firstMeetingDay(weekly(DAYS.WEDNESDAY), short.teachingStart, short.teachingEnd),
    null,
  )
})

test('builds one recurring Cairo-time event per meeting with the required details', () => {
  const schedule = {
    entries: [
      {
        course: { code: 'CSEN 701', name: 'Embedded System Architecture' },
        offering: { instructors: ['Dr. Ali Hassan'] },
        slots: [
          {
            slotType: SLOT_TYPES.LECTURE,
            groupNumber: 1,
            meetings: [weekly(DAYS.SUNDAY), biweekly(DAYS.TUESDAY, MEETING_WEEKS.EVEN)],
          },
        ],
      },
      {
        course: { code: 'AS 102', name: 'English for Academic Purposes' },
        offering: { instructors: [] },
        slots: [{ slotType: SLOT_TYPES.TUTORIAL, groupNumber: 3, meetings: [weekly(DAYS.MONDAY)] }],
      },
    ],
  }
  const events = buildCalendarEvents(schedule, term)
  assert.equal(events.length, 3)
  const [sunday, monday, tuesday] = events
  assert.equal(sunday.summary, 'CSEN 701 Embedded System Architecture (Lecture 1)')
  assert.equal(sunday.location, 'H12')
  assert.deepEqual(sunday.start, { dateTime: '2026-10-04T10:00:00', timeZone: 'Africa/Cairo' })
  assert.deepEqual(sunday.end, { dateTime: '2026-10-04T11:30:00', timeZone: 'Africa/Cairo' })
  assert.deepEqual(sunday.recurrence, ['RRULE:FREQ=WEEKLY;INTERVAL=1;UNTIL=20270107T235959Z'])
  assert.match(sunday.description, /Course: CSEN 701 Embedded System Architecture/)
  assert.match(sunday.description, /Slot: Lecture 1/)
  assert.match(sunday.description, /Time: Sunday 10:00 AM–11:30 AM, every week/)
  assert.match(sunday.description, /Room: H12/)
  assert.match(sunday.description, /Instructor: Dr\. Ali Hassan/)

  assert.equal(tuesday.start.dateTime, '2026-10-13T10:00:00')
  assert.deepEqual(tuesday.recurrence, ['RRULE:FREQ=WEEKLY;INTERVAL=2;UNTIL=20270107T235959Z'])
  assert.match(tuesday.description, /every other week \(even weeks\)/)

  // No instructor line when none is known.
  assert.equal(monday.summary, 'AS 102 English for Academic Purposes (Tutorial 3)')
  assert.doesNotMatch(monday.description, /Instructor/)
})
