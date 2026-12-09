import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DAYS, MEETING_FREQUENCIES } from '../constants/index.js'
import { buildTimes, cairoNow, parseAvailability, splitWindow } from './appointments.service.js'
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
    bookedTimes: new Set(['2026-12-13 09:30']),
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
    bookedTimes: new Set(),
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
