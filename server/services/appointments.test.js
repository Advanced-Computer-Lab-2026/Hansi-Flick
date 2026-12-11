import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DAYS, MEETING_FREQUENCIES } from '../constants/index.js'
import {
  buildTimes,
  cairoNow,
  dueReminder,
  overlapsHeld,
  parseAvailability,
  splitWindow,
} from './appointments.service.js'
import { BUSY_KINDS, toDay } from './free-time.service.js'

const term = {
  teachingStart: new Date('2026-09-19T00:00:00+02:00'),
  teachingEnd: new Date('2026-12-24T00:00:00+02:00'),
}

const fieldsOf = (fn) => {
  try {
    fn()
  } catch (error) {
    return error.errors.map((e) => e.field)
  }
  return []
}

test('cairoNow gives the Cairo date and time', () => {
  // 22:30 UTC is 00:30 the next day in Cairo (UTC+2 in December).
  assert.deepEqual(cairoNow(new Date('2026-12-11T22:30:00Z')), {
    date: '2026-12-12',
    time: '00:30',
  })
})

test('splitWindow cuts a window into back-to-back meetings and drops a short leftover', () => {
  assert.deepEqual(splitWindow({ startTime: '12:00', endTime: '13:10' }, 20), [
    { startTime: '12:00', endTime: '12:20' },
    { startTime: '12:20', endTime: '12:40' },
    { startTime: '12:40', endTime: '13:00' },
  ])
  assert.deepEqual(splitWindow({ startTime: '12:00', endTime: '12:15' }, 20), [])
})

test('parseAvailability accepts valid times and sorts the windows', () => {
  const result = parseAvailability({
    appointmentLength: '20',
    office: ' C3.201 ',
    windows: [
      { day: DAYS.MONDAY, startTime: '12:00', endTime: '13:00' },
      { day: DAYS.SATURDAY, startTime: '10:00', endTime: '11:00' },
    ],
  })
  assert.equal(result.appointmentLength, 20)
  assert.equal(result.office, 'C3.201')
  assert.deepEqual(
    result.windows.map((w) => w.day),
    [DAYS.SATURDAY, DAYS.MONDAY],
  )
})

test('parseAvailability rejects bad lengths, missing office, short and overlapping windows', () => {
  assert.deepEqual(
    fieldsOf(() =>
      parseAvailability({
        appointmentLength: 25,
        office: '',
        windows: [{ day: DAYS.MONDAY, startTime: '12:00', endTime: '13:00' }],
      }),
    ),
    ['appointmentLength', 'office'],
  )
  assert.deepEqual(
    fieldsOf(() =>
      parseAvailability({
        appointmentLength: 30,
        office: 'C3.201',
        windows: [
          { day: DAYS.MONDAY, startTime: '12:00', endTime: '12:20' },
          { day: DAYS.SUNDAY, startTime: '12:00', endTime: '11:00' },
          { day: DAYS.TUESDAY, startTime: '10:00', endTime: '12:00' },
          { day: DAYS.TUESDAY, startTime: '11:00', endTime: '13:00' },
        ],
      }),
    ),
    ['windows.0.endTime', 'windows.1.endTime', 'windows.3.startTime'],
  )
  assert.deepEqual(
    fieldsOf(() => parseAvailability({ appointmentLength: 20, office: 'C3', windows: [] })),
    ['windows'],
  )
})

test('buildTimes marks passed, booked and clashing times with the reason', () => {
  const availability = {
    appointmentLength: 30,
    windows: [{ day: DAYS.SUNDAY, startTime: '08:00', endTime: '10:00' }],
  }
  const studentBusy = [
    {
      kind: BUSY_KINDS.CLASS,
      label: 'CSEN 701 Lecture 1',
      day: DAYS.SUNDAY,
      startTime: '08:15',
      endTime: '09:45',
      frequency: MEETING_FREQUENCIES.WEEKLY,
    },
  ]
  // Sunday 13 December, at 08:10 Cairo time.
  const times = buildTimes({
    availability,
    days: [toDay('2026-12-13')],
    advisorHeld: [{ date: '2026-12-13', startTime: '09:30', endTime: '09:50' }],
    studentBusy,
    term,
    now: { date: '2026-12-13', time: '08:10' },
  })
  assert.deepEqual(
    times.map((t) => [t.startTime, t.available, t.reason]),
    [
      ['08:00', false, 'Already passed'],
      ['08:30', false, 'You have CSEN 701 Lecture 1'],
      ['09:00', false, 'You have CSEN 701 Lecture 1'],
      ['09:30', false, 'Booked'],
    ],
  )
  // The same window a week later, with nothing in the way except the class.
  const later = buildTimes({
    availability,
    days: [toDay('2026-12-20')],
    advisorHeld: [],
    studentBusy: [],
    term,
    now: { date: '2026-12-13', time: '08:10' },
  })
  assert.equal(
    later.every((t) => t.available),
    true,
  )
  assert.equal(later.length, 4)
})

test('a time that overlaps an older booking is taken, even if it starts at a different minute', () => {
  // The Advisor booked 09:20-09:40 with 20-minute meetings, then switched to 30 minutes.
  const times = buildTimes({
    availability: {
      appointmentLength: 30,
      windows: [{ day: DAYS.SUNDAY, startTime: '09:00', endTime: '10:30' }],
    },
    days: [toDay('2026-12-20')],
    advisorHeld: [{ date: '2026-12-20', startTime: '09:20', endTime: '09:40' }],
    studentBusy: [],
    term,
    now: { date: '2026-12-13', time: '08:00' },
  })
  assert.deepEqual(
    times.map((t) => [t.startTime, t.reason]),
    [
      ['09:00', 'Booked'],
      ['09:30', 'Booked'],
      ['10:00', null],
    ],
  )
})

test('overlapsHeld ignores other dates and back-to-back meetings', () => {
  const held = [{ date: '2026-12-20', startTime: '09:20', endTime: '09:40' }]
  assert.equal(overlapsHeld(held, '2026-12-20', { startTime: '09:40', endTime: '10:00' }), false)
  assert.equal(overlapsHeld(held, '2026-12-21', { startTime: '09:20', endTime: '09:40' }), false)
  assert.equal(overlapsHeld(held, '2026-12-20', { startTime: '09:30', endTime: '09:50' }), true)
})

// Sun 13 Dec 2026, 09:00 in Cairo (UTC+2), booked a week ahead.
const reminderFor = (extra = {}) => ({
  status: 'booked',
  date: new Date('2026-12-13T00:00:00Z'),
  startTime: '09:00',
  remindersSent: [],
  createdAt: new Date('2026-12-06T10:00:00Z'),
  ...extra,
})

test('dueReminder: the day reminder within 24 hours, the hour reminder within the hour', () => {
  // 2 days before: nothing yet.
  assert.equal(dueReminder(reminderFor(), new Date('2026-12-11T07:00:00Z')), null)
  // 20 hours before (13:00 Cairo the day before).
  assert.equal(dueReminder(reminderFor(), new Date('2026-12-12T11:00:00Z')), 'day')
  // 30 minutes before (08:30 Cairo).
  assert.equal(dueReminder(reminderFor(), new Date('2026-12-13T06:30:00Z')), 'hour')
})

test('dueReminder: each reminder goes out once, and none after the start or when not booked', () => {
  const dayBefore = new Date('2026-12-12T11:00:00Z')
  const halfHourBefore = new Date('2026-12-13T06:30:00Z')
  assert.equal(dueReminder(reminderFor({ remindersSent: ['day'] }), dayBefore), null)
  assert.equal(dueReminder(reminderFor({ remindersSent: ['day', 'hour'] }), halfHourBefore), null)
  assert.equal(dueReminder(reminderFor(), new Date('2026-12-13T07:05:00Z')), null)
  assert.equal(dueReminder(reminderFor({ status: 'cancelled' }), halfHourBefore), null)
})

test('dueReminder: no day reminder for a booking made less than a day ahead', () => {
  const bookedLate = reminderFor({ createdAt: new Date('2026-12-12T09:00:00Z') })
  assert.equal(dueReminder(bookedLate, new Date('2026-12-12T11:00:00Z')), null)
  // The hour reminder still comes.
  assert.equal(dueReminder(bookedLate, new Date('2026-12-13T06:30:00Z')), 'hour')
})
