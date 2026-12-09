import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DAYS, MEETING_FREQUENCIES, MEETING_WEEKS } from '../constants/index.js'
import {
  BUSY_KINDS,
  MAX_SEARCH_DAYS,
  busyItemClashes,
  clashesAt,
  dayOfDate,
  isTeachingDay,
  isoDate,
  teachingDaysBetween,
  toDay,
  weekParity,
} from './free-time.service.js'

// Shaped like the seeded Winter 2026/2027 term: teaching starts Saturday 19 September
// (week 1, odd) and ends Thursday 24 December.
const term = {
  teachingStart: new Date('2026-09-19T00:00:00+02:00'),
  teachingEnd: new Date('2026-12-24T00:00:00+02:00'),
}

const classItem = (overrides = {}) => ({
  kind: BUSY_KINDS.CLASS,
  label: 'CSEN 701 Lecture 1',
  day: DAYS.SATURDAY,
  startTime: '08:15',
  endTime: '09:45',
  frequency: MEETING_FREQUENCIES.WEEKLY,
  ...overrides,
})

// ---------------------------------------------------------------------------
// Dates and weeks
// ---------------------------------------------------------------------------

test('toDay reads YYYY-MM-DD as that calendar day and rejects impossible dates', () => {
  assert.equal(toDay('2026-12-12').toISOString(), '2026-12-12T00:00:00.000Z')
  assert.equal(isoDate(new Date('2026-12-12T23:30:00+02:00')), '2026-12-12')
  // 23:30 UTC on the 11th is already the 12th in Cairo.
  assert.equal(isoDate(new Date('2026-12-11T23:30:00Z')), '2026-12-12')
  assert.throws(() => toDay('2026-02-30'), /not a valid date/)
  assert.throws(() => toDay('soon'), /valid date/)
})

test('dayOfDate gives the GUC day and null on Friday', () => {
  assert.equal(dayOfDate('2026-12-12'), DAYS.SATURDAY)
  assert.equal(dayOfDate('2026-12-10'), DAYS.THURSDAY)
  assert.equal(dayOfDate('2026-12-11'), null)
})

test('weekParity counts Saturday-started weeks from the first teaching week', () => {
  assert.equal(weekParity('2026-09-19', term.teachingStart), MEETING_WEEKS.ODD)
  assert.equal(weekParity('2026-09-24', term.teachingStart), MEETING_WEEKS.ODD)
  assert.equal(weekParity('2026-09-26', term.teachingStart), MEETING_WEEKS.EVEN)
  // Week 12 starts Saturday 5 December, week 13 on Saturday 12 December.
  assert.equal(weekParity('2026-12-10', term.teachingStart), MEETING_WEEKS.EVEN)
  assert.equal(weekParity('2026-12-12', term.teachingStart), MEETING_WEEKS.ODD)
})

test('isTeachingDay is false on Fridays and outside the teaching period', () => {
  assert.equal(isTeachingDay('2026-12-12', term), true)
  assert.equal(isTeachingDay('2026-12-11', term), false)
  assert.equal(isTeachingDay('2026-09-18', term), false)
  assert.equal(isTeachingDay('2026-12-24', term), true)
  assert.equal(isTeachingDay('2026-12-26', term), false)
})

test('teachingDaysBetween skips Fridays and caps the range', () => {
  const days = teachingDaysBetween('2026-12-10', '2026-12-13', term).map(isoDate)
  assert.deepEqual(days, ['2026-12-10', '2026-12-12', '2026-12-13'])
  assert.throws(() => teachingDaysBetween('2026-12-13', '2026-12-10', term), /on or after/)
  assert.throws(
    () => teachingDaysBetween('2026-10-01', '2026-12-01', term),
    new RegExp(`at most ${MAX_SEARCH_DAYS} days`),
  )
})

// ---------------------------------------------------------------------------
// Clashes
// ---------------------------------------------------------------------------

test('a weekly class clashes on its day and time in any teaching week', () => {
  const when = { date: '2026-12-12', startTime: '08:15', endTime: '09:45' }
  assert.equal(busyItemClashes(classItem(), when, term), true)
  assert.equal(
    busyItemClashes(classItem(), { ...when, startTime: '10:00', endTime: '11:30' }, term),
    false,
  )
  assert.equal(busyItemClashes(classItem(), { ...when, date: '2026-12-13' }, term), false)
})

test('a class never clashes outside the teaching period', () => {
  const when = { date: '2026-12-26', startTime: '08:15', endTime: '09:45' }
  assert.equal(busyItemClashes(classItem(), when, term), false)
})

test('an every-other-week class only clashes in its odd or even weeks', () => {
  const oddOnly = classItem({ frequency: MEETING_FREQUENCIES.BIWEEKLY, weeks: MEETING_WEEKS.ODD })
  const evenOnly = classItem({ frequency: MEETING_FREQUENCIES.BIWEEKLY, weeks: MEETING_WEEKS.EVEN })
  const week13 = { date: '2026-12-12', startTime: '08:15', endTime: '09:45' }
  const week12 = { date: '2026-12-05', startTime: '08:15', endTime: '09:45' }
  assert.equal(busyItemClashes(oddOnly, week13, term), true)
  assert.equal(busyItemClashes(evenOnly, week13, term), false)
  assert.equal(busyItemClashes(oddOnly, week12, term), false)
  assert.equal(busyItemClashes(evenOnly, week12, term), true)
})

test('make-up sessions and appointments clash only on their own date', () => {
  const appointment = {
    kind: BUSY_KINDS.APPOINTMENT,
    label: 'Advising appointment (AP-0001)',
    date: '2026-12-13',
    day: DAYS.SUNDAY,
    startTime: '12:00',
    endTime: '12:20',
  }
  const makeUp = { ...appointment, kind: BUSY_KINDS.MAKE_UP, startTime: '11:45', endTime: '13:15' }
  const sameTime = { date: '2026-12-13', startTime: '12:10', endTime: '12:30' }
  assert.equal(busyItemClashes(appointment, sameTime, term), true)
  assert.equal(busyItemClashes(makeUp, sameTime, term), true)
  // Next Sunday is free: these happen once.
  assert.equal(busyItemClashes(appointment, { ...sameTime, date: '2026-12-20' }, term), false)
  // Back to back is not a clash.
  assert.equal(
    busyItemClashes(appointment, { ...sameTime, startTime: '12:20', endTime: '12:40' }, term),
    false,
  )
})

test('clashesAt returns only the clashing items', () => {
  const items = [
    classItem(),
    classItem({ day: DAYS.SUNDAY, label: 'CSEN 702 Tutorial 3' }),
    {
      kind: BUSY_KINDS.APPOINTMENT,
      label: 'AP',
      date: '2026-12-12',
      startTime: '09:00',
      endTime: '09:20',
    },
  ]
  const found = clashesAt(items, { date: '2026-12-12', startTime: '08:15', endTime: '09:45' }, term)
  assert.deepEqual(
    found.map((item) => item.label),
    ['CSEN 701 Lecture 1', 'AP'],
  )
})
