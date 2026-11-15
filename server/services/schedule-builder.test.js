import assert from 'node:assert/strict'
import test from 'node:test'
import {
  COURSE_RECORD_STATUS,
  COURSE_TYPES,
  MAJORS,
  PUBLICATION_STATUS,
  ROLES,
  SCHEDULE_STATUS,
  SEASONS,
} from '../constants/index.js'
import {
  creditSummary,
  planOptionalCourses,
  eligibleNonMandatoryOfferings,
  draftRevision,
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

test('optional removals preserve mandatory courses and leave financial records to their own flow', () => {
  assert.deepEqual(plan({ offeringIds: [] }), [mandatory])
})

test('reject stale eligibility, duplicate selections, optional mandatory courses and non-drafts', () => {
  assert.throws(
    () => plan({ eligibleOfferings: [], offeringIds: ['optional-offering', 'new-offering'] }),
    /no longer eligible/,
  )
  assert.throws(
    () => plan({ offeringIds: ['optional-offering', 'optional-offering'] }),
    /only once/,
  )
  assert.throws(
    () => plan({ mandatoryReady: false, offeringIds: ['optional-offering', 'new-offering'] }),
    /mandatory-course/,
  )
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

test('real saves reject forbidden roles and malformed payloads before database access', async () => {
  for (const role of [ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT, ROLES.ADMINISTRATOR])
    await assert.rejects(saveBuilder({ role }), (error) => error.statusCode === 403)
  await assert.rejects(
    saveBuilder({ role: ROLES.ADVISOR, inAdvisingSystem: false }),
    (error) => error.statusCode === 403,
  )
  await assert.rejects(
    saveBuilder({ role: ROLES.COORDINATOR }, '123456789012345678901234', { status: 'processed' }),
    (error) => error.statusCode === 400,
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

test('eligibility checks real offering publication, term, season, prerequisites, major and progression', () => {
  const student = { major: MAJORS.CSEN, currentSemester: 5 }
  const term = { _id: 'term', season: SEASONS.WINTER }
  const offering = {
    _id: 'offering',
    term: 'term',
    publicationStatus: PUBLICATION_STATUS.PUBLISHED,
    eligibleGroups: [{ major: MAJORS.CSEN, semester: 3 }],
    course: {
      _id: 'course',
      code: 'CSEN 301',
      courseType: COURSE_TYPES.CORE,
      prerequisites: ['prereq'],
      curriculum: [{ major: MAJORS.CSEN, semester: 3 }],
      offeringSeasons: [SEASONS.WINTER],
    },
  }
  const passed = [{ course: 'prereq', status: COURSE_RECORD_STATUS.PASSED }]
  const eligible = (candidate = offering, records = passed, mandatory = new Set()) =>
    eligibleNonMandatoryOfferings(student, term, [candidate], records, mandatory)
  assert.equal(eligible().length, 1)
  assert.equal(eligible({ ...offering, publicationStatus: PUBLICATION_STATUS.DRAFT }).length, 0)
  assert.equal(eligible({ ...offering, term: 'other' }).length, 0)
  assert.equal(eligible(offering, []).length, 0)
  assert.equal(
    eligible(offering, [...passed, { course: 'course', status: COURSE_RECORD_STATUS.PASSED }])
      .length,
    0,
  )
  assert.equal(eligible(offering, passed, new Set(['course'])).length, 0)
  for (const course of [
    { ...offering.course, offeringSeasons: [SEASONS.SPRING] },
    { ...offering.course, curriculum: [{ major: MAJORS.CSEN, semester: 7 }] },
    { ...offering.course, curriculum: [{ major: MAJORS.DMET, semester: 3 }] },
  ])
    assert.equal(eligible({ ...offering, course }).length, 0)
})

test('revision protects slot edits even when timestamps do not change', () => {
  const base = {
    _id: 'schedule',
    updatedAt: new Date(),
    entries: [mandatory, retained],
    status: SCHEDULE_STATUS.DRAFT,
  }
  assert.notEqual(
    draftRevision(base),
    draftRevision({ ...base, entries: [mandatory, { ...retained, slots: [] }] }),
  )
  assert.notEqual(
    draftRevision(base),
    draftRevision({ ...base, status: SCHEDULE_STATUS.PROCESSED }),
  )
  assert.equal(creditSummary([], 30, 100).extra, 4)
  assert.deepEqual(plan({ eligibleOfferings: [] }), [mandatory, retained])
})
