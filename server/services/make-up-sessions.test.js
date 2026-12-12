import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DAYS, SLOT_TYPES } from '../constants/index.js'
import { MAX_SEARCH_DAYS } from './free-time.service.js'
import {
  bookingConflictMessage,
  DEFAULT_SEARCH_DAYS,
  describeSession,
  groupName,
  parseBooking,
  parseRange,
} from './make-up-sessions.service.js'

const SLOT_ID = '6650f1c2a1b2c3d4e5f60718'
const booking = (overrides = {}) => ({
  slot: SLOT_ID,
  date: '2026-12-12',
  startTime: '10:00',
  room: ' c7.201 ',
  reason: 'Lecture cancelled for the department meeting',
  ...overrides,
})

test('parseRange defaults to two weeks from today', () => {
  assert.deepEqual(parseRange({}, '2026-12-10'), { from: '2026-12-10', to: '2026-12-23' })
  assert.equal(DEFAULT_SEARCH_DAYS, 14)
})

test('parseRange never starts before today', () => {
  assert.deepEqual(parseRange({ from: '2026-12-01', to: '2026-12-15' }, '2026-12-10'), {
    from: '2026-12-10',
    to: '2026-12-15',
  })
})

test('parseRange rejects bad, reversed and too-long ranges', () => {
  assert.throws(() => parseRange({ from: '12/12/2026' }, '2026-12-10'), /valid start date/)
  assert.throws(() => parseRange({ to: 'soon' }, '2026-12-10'), /valid end date/)
  assert.throws(() => parseRange({ to: '2026-12-09' }, '2026-12-10'), /on or after/)
  assert.throws(
    () => parseRange({ from: '2026-12-10', to: '2027-01-20' }, '2026-12-10'),
    new RegExp(`at most ${MAX_SEARCH_DAYS} days`),
  )
})

test('parseBooking cleans a valid booking and fills the end time', () => {
  assert.deepEqual(parseBooking(booking()), {
    slot: SLOT_ID,
    date: '2026-12-12',
    startTime: '10:00',
    endTime: '11:30',
    room: 'C7.201',
    reason: 'Lecture cancelled for the department meeting',
  })
})

test('parseBooking rejects a time outside the five daily slots', () => {
  assert.throws(() => parseBooking(booking({ startTime: '09:00' })), /five daily time slots/)
})

test('parseBooking requires a group, room and reason', () => {
  assert.throws(() => parseBooking(booking({ slot: 'abc' })), /Choose a group/)
  assert.throws(() => parseBooking(booking({ room: '  ' })), /Choose a room/)
  assert.throws(() => parseBooking(booking({ reason: '' })), /why the session is needed/)
  assert.throws(() => parseBooking(booking({ reason: 'x'.repeat(501) })), /under 500/)
})

test('groupName and describeSession read like the notifications', () => {
  assert.equal(
    groupName('CSEN 701', { slotType: SLOT_TYPES.TUTORIAL, groupNumber: 4 }),
    'CSEN 701 Tutorial 4',
  )
  assert.equal(
    describeSession({
      date: new Date('2026-12-12T00:00:00Z'),
      day: DAYS.SATURDAY,
      startTime: '10:00',
      endTime: '11:30',
      room: 'C7.201',
    }),
    'Saturday 12 Dec 2026, 10:00 AM–11:30 AM in C7.201',
  )
})

test('bookingConflictMessage explains a booking the database refused', () => {
  const values = { room: 'C7.201' }
  const duplicate = (keyPattern) => Object.assign(new Error('E11000'), { code: 11000, keyPattern })
  assert.equal(
    bookingConflictMessage(duplicate({ room: 1, date: 1, startTime: 1 }), values),
    'C7.201 was just booked at that time. Pick another room',
  )
  assert.equal(
    bookingConflictMessage(duplicate({ slot: 1, date: 1, startTime: 1 }), values),
    'This group already has a make-up session at that time',
  )
  // Other duplicate keys (e.g. the reference) and other errors are not booking clashes.
  assert.equal(bookingConflictMessage(duplicate({ reference: 1 }), values), null)
  assert.equal(bookingConflictMessage(new Error('boom'), values), null)
})
