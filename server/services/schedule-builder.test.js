import assert from 'node:assert/strict'
import test from 'node:test'
import { ROLES, SCHEDULE_STATUS } from '../constants/index.js'
import {
  creditSummary,
  planOptionalCourses,
  readBuilder,
  saveBuilder,
} from './schedule-builder.service.js'

const mandatory = {
  course: { _id: 'mandatory', creditHours: 8 },
  offering: 'mandatory-offering',
  slots: ['slot'],
  isMandatory: true,
}
const retained = {
  course: { _id: 'optional', creditHours: 6 },
  offering: 'optional-offering',
  slots: ['reserved-slot'],
  isMandatory: false,
  extraHoursRequest: 'request',
}
const eligibleOfferings = [
  { _id: 'optional-offering', course: retained.course },
  { _id: 'new-offering', course: { _id: 'new', creditHours: 4 } },
]
const schedule = { status: SCHEDULE_STATUS.DRAFT, entries: [mandatory, retained] }
const plan = (overrides = {}) =>
  planOptionalCourses({
    schedule,
    offeringIds: ['optional-offering'],
    eligibleOfferings,
    mandatoryReady: true,
    ...overrides,
  })

test('optional additions preserve mandatory entries, assigned slots and payment links', () => {
  const result = plan({ offeringIds: ['optional-offering', 'new-offering'] })
  assert.equal(result[0], mandatory)
  assert.equal(result[1], retained)
  assert.deepEqual(result[2], {
    course: eligibleOfferings[1].course,
    offering: 'new-offering',
    slots: [],
    isMandatory: false,
  })
  assert.equal(schedule.entries.length, 2)
})

test('plain optional course removal leaves mandatory selections intact', () => {
  const result = plan({
    schedule: {
      ...schedule,
      entries: [mandatory, { ...retained, slots: [], extraHoursRequest: undefined }],
    },
    offeringIds: [],
  })
  assert.deepEqual(result, [mandatory])
})

test('slot and payment linked removals await coordinated owner integration', () => {
  assert.throws(() => plan({ offeringIds: [] }), /assigned slots/)
  assert.throws(
    () =>
      plan({
        schedule: { ...schedule, entries: [mandatory, { ...retained, slots: [] }] },
        offeringIds: [],
      }),
    /extra-hours/,
  )
})

test('reject stale eligibility, duplicate selections, optional mandatory courses and non-drafts', () => {
  assert.throws(() => plan({ eligibleOfferings: [] }), /no longer eligible/)
  assert.throws(
    () => plan({ offeringIds: ['optional-offering', 'optional-offering'] }),
    /only once/,
  )
  assert.throws(() => plan({ mandatoryReady: false }), /mandatory-course/)
  assert.throws(
    () =>
      plan({
        offeringIds: ['mandatory-offering'],
        eligibleOfferings: [{ _id: 'mandatory-offering', course: mandatory.course }],
      }),
    /Mandatory courses/,
  )
  for (const status of [SCHEDULE_STATUS.PROCESSED, SCHEDULE_STATUS.READY_FOR_STUDENT_REVIEW])
    assert.throws(() => plan({ schedule: { ...schedule, status } }), /Only draft/)
  assert.throws(() => plan({ offeringIds: 'optional-offering' }), /list/)
})

test('credit totals include mandatory hours and expose unknown allowance and deficits', () => {
  assert.deepEqual(creditSummary(schedule.entries, 30, 3), {
    selected: 14,
    allowed: 30,
    extra: 3,
    remaining: 19,
  })
  assert.equal(creditSummary(schedule.entries, null).remaining, null)
  assert.equal(creditSummary(schedule.entries, 10).remaining, -4)
  assert.throws(() => creditSummary([mandatory, mandatory], 30), /more than once/)
  assert.throws(() => creditSummary([{ course: { _id: 'missing' } }], 30), /unavailable credit/)
  assert.throws(() => creditSummary([], 30, -1), /extra hours/)
})

test('real saves cannot bypass unfinished policy integrations', () => {
  assert.throws(
    () => saveBuilder({ role: ROLES.COORDINATOR }),
    (error) => error.statusCode === 503,
  )
  for (const role of [ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT, ROLES.ADMINISTRATOR])
    assert.throws(
      () => saveBuilder({ role }),
      (error) => error.statusCode === 403,
    )
  assert.throws(
    () => saveBuilder({ role: ROLES.ADVISOR, inAdvisingSystem: false }),
    (error) => error.statusCode === 403,
  )
})

test('read validation rejects invalid IDs and forbidden roles before database access', async () => {
  await assert.rejects(readBuilder({ role: ROLES.COORDINATOR }, 'bad'), /Invalid student/)
  await assert.rejects(
    readBuilder({ role: ROLES.COORDINATOR }, '123456789012345678901234', 'bad'),
    /Invalid term/,
  )
  await assert.rejects(
    readBuilder({ role: ROLES.ADMINISTRATOR }, '123456789012345678901234'),
    (error) => error.statusCode === 403,
  )
})
