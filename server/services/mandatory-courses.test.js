import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import mongoose from 'mongoose'
import {
  COURSE_RECORD_STATUS,
  EXTRA_HOURS_DECISION,
  PUBLICATION_STATUS,
  REQUEST_DECISION,
  ROLES,
  SCHEDULE_STATUS,
  SEASONS,
} from '../constants/index.js'
import { getAllowance } from './advising-details.service.js'
import {
  ALREADY_NON_MANDATORY_STATUS,
  BACHELOR_PROJECT_HOURS,
  EDITABLE,
  EXTRA_HOURS_EXCLUDED,
  MAX_SELECTED_COURSES,
  MESSAGES,
  NOT_OFFERED,
  NULL_ALLOWANCE_STATUS,
  ONLY_ASSIGNED_ADVISOR,
  OTHERS_MUST_FIT_STATUS,
  buildCandidates,
  buildWarnings,
  editBlockReason,
  findStaleMandatory,
  getRemainingAllowance,
  notOfferedReason,
  parseCourseIds,
  validateSelection,
} from './mandatory-courses.service.js'

// Req 63 (Mohy). Pure functions only; no database.
const id = () => new mongoose.Types.ObjectId()
const { FAILED, PASSED, UNATTENDED } = COURSE_RECORD_STATUS

const course = (code, creditHours) => ({ _id: id(), code, name: `${code} name`, creditHours })
const record = (c, status, academicYear = '2025/2026') => ({
  _id: id(),
  course: c,
  status,
  academicYear,
  season: 'winter',
})
const published = (c) => ({
  _id: id(),
  course: c._id,
  publicationStatus: PUBLICATION_STATUS.PUBLISHED,
})
const unpublished = (c) => ({ ...published(c), publicationStatus: PUBLICATION_STATUS.DRAFT })

// Seven courses, 32 hours in all: the hours used by the seed (req 63 fixtures).
const c701 = course('CSEN 701', 5)
const c702 = course('CSEN 702', 5)
const c703 = course('CSEN 703', 4)
const d502 = course('DMET 502', 6)
const c901 = course('CSEN 901', 4)
const c903 = course('CSEN 903', 4)
const d901 = course('DMET 901', 4)
const ALL = [c701, c702, c703, d502, c901, c903, d901]

const candidatesFor = (courses, extra = {}) =>
  buildCandidates({
    records: courses.map((c) => record(c, FAILED)),
    offerings: courses.map(published),
    ...extra,
  })
const ids = (...courses) => courses.map((c) => String(c._id))
const throwsStatus = (fn, status, pattern) =>
  assert.throws(fn, (error) => {
    assert.equal(error.statusCode, status)
    if (pattern) assert.match(error.message, pattern)
    return true
  })

describe('parseCourseIds', () => {
  test('accepts distinct IDs and an empty list', () => {
    assert.deepEqual(parseCourseIds([]), [])
    assert.equal(parseCourseIds(ids(c701, c702)).length, 2)
  })
  test('rejects a non-array, non-strings and malformed IDs with 400', () => {
    for (const bad of [undefined, null, 'abc', { 0: 'x' }, 5]) {
      throwsStatus(() => parseCourseIds(bad), 400, /list/)
    }
    throwsStatus(() => parseCourseIds([123]), 400, /valid course ID/)
    throwsStatus(() => parseCourseIds(['not-an-id']), 400, /valid course ID/)
    throwsStatus(() => parseCourseIds([{ _id: String(id()) }]), 400, /valid course ID/)
  })
  test('rejects duplicate IDs, including different letter case', () => {
    const one = String(id())
    throwsStatus(() => parseCourseIds([one, one]), 400, /only once/)
    throwsStatus(() => parseCourseIds([one, one.toUpperCase()]), 400, /only once/)
  })
  test('rejects more than the maximum', () => {
    const many = Array.from({ length: MAX_SELECTED_COURSES + 1 }, () => String(id()))
    throwsStatus(() => parseCourseIds(many), 400, /at most/)
  })
})

describe('buildCandidates', () => {
  test('a failed course later passed is not a candidate (req 61 rule reused)', () => {
    const list = buildCandidates({
      records: [record(c701, FAILED), record(c702, FAILED), record(c702, PASSED, '2026/2027')],
      offerings: [published(c701), published(c702)],
    })
    assert.deepEqual(
      list.map((c) => c.course.code),
      ['CSEN 701'],
    )
  })
  test('failed and unattended reasons are kept; allow-listed course fields only', () => {
    const [candidate] = buildCandidates({
      records: [record(c703, UNATTENDED), record(c703, FAILED)],
      offerings: [published(c703)],
    })
    assert.deepEqual(candidate.reasons.sort(), [FAILED, UNATTENDED])
    assert.deepEqual(Object.keys(candidate.course).sort(), ['_id', 'code', 'creditHours', 'name'])
    assert.equal(candidate.selectable, true)
    assert.equal(candidate.unavailableReason, null)
  })
  test('C3: three reasons, checked as season, then no offering, then unpublished', () => {
    const springOnly = { ...course('CSEN 602', 4), offeringSeasons: [SEASONS.SPRING] }
    const springUnpublished = { ...course('CSEN 604', 4), offeringSeasons: [SEASONS.SPRING] }
    const winterNone = { ...course('MATH 103', 8), offeringSeasons: [SEASONS.WINTER] }
    const winterDraft = { ...course('CSEN 501', 6), offeringSeasons: [SEASONS.WINTER] }
    const list = buildCandidates({
      records: [springOnly, springUnpublished, winterNone, winterDraft].map((c) =>
        record(c, FAILED),
      ),
      offerings: [unpublished(springUnpublished), unpublished(winterDraft)],
      termSeason: SEASONS.WINTER,
    })
    const by = Object.fromEntries(list.map((c) => [c.course.code, c]))
    const expected = {
      'CSEN 602': ['season', 'Not offered in Winter'],
      // Season wins over an unpublished offering.
      'CSEN 604': ['season', 'Not offered in Winter'],
      'MATH 103': ['noOffering', 'No offering this term'],
      'CSEN 501': ['unpublished', 'Not published yet for this term'],
    }
    for (const [code, [key, text]] of Object.entries(expected)) {
      const candidate = by[code]
      assert.equal(candidate.notOfferedReason, key, code)
      assert.equal(candidate.unavailableReason, text, code)
      assert.equal(candidate.offered, false)
      assert.equal(candidate.offering, null)
      assert.equal(candidate.selectable, false)
      // offeringSeasons is used, not sent.
      assert.deepEqual(Object.keys(candidate.course).sort(), ['_id', 'code', 'creditHours', 'name'])
    }
    assert.equal(NOT_OFFERED.text.season(SEASONS.SPRING), 'Not offered in Spring')
  })
  test('C3: an empty offeringSeasons skips the season check', () => {
    const noSeasons = { ...course('CSEN 911', 4), offeringSeasons: [] }
    assert.equal(
      notOfferedReason({ course: noSeasons, offering: null, termSeason: SEASONS.WINTER }),
      NOT_OFFERED.NO_OFFERING,
    )
    assert.equal(
      notOfferedReason({
        course: noSeasons,
        offering: unpublished(noSeasons),
        termSeason: SEASONS.WINTER,
      }),
      NOT_OFFERED.UNPUBLISHED,
    )
  })
  test('C3: a published offering is selectable whatever the catalogue season says', () => {
    const springOnly = { ...course('CSEN 602', 4), offeringSeasons: [SEASONS.SPRING] }
    const [candidate] = buildCandidates({
      records: [record(springOnly, FAILED)],
      offerings: [published(springOnly)],
      termSeason: SEASONS.WINTER,
    })
    assert.equal(candidate.offered, true)
    assert.equal(candidate.notOfferedReason, null)
    assert.equal(candidate.selectable, true)
  })
  test('C3: approved removal and extra hours are still named first', () => {
    const springOnly = { ...course('CSEN 602', 4), offeringSeasons: [SEASONS.SPRING] }
    const [candidate] = buildCandidates({
      records: [record(springOnly, FAILED)],
      removals: [{ course: springOnly._id, status: REQUEST_DECISION.APPROVED }],
      termSeason: SEASONS.WINTER,
    })
    assert.equal(candidate.notOfferedReason, 'season')
    assert.match(candidate.unavailableReason, /approved removal/)
  })
  test('C2: only an approved removal makes a course not mandatory', () => {
    const removals = [
      { course: c701._id, status: REQUEST_DECISION.APPROVED },
      { course: c702._id, status: REQUEST_DECISION.PENDING },
      { course: c703._id, status: REQUEST_DECISION.REJECTED },
      // A rejected request followed by an approved one: approved wins.
      { course: d502._id, status: REQUEST_DECISION.REJECTED },
      { course: d502._id, status: REQUEST_DECISION.APPROVED },
    ]
    const list = candidatesFor([c701, c702, c703, d502], { removals })
    const by = Object.fromEntries(list.map((c) => [c.course.code, c]))
    assert.equal(by['CSEN 701'].removed, true)
    assert.equal(by['CSEN 701'].selectable, false)
    assert.match(by['CSEN 701'].unavailableReason, /approved removal/)
    assert.equal(by['CSEN 702'].removed, false)
    assert.equal(by['CSEN 702'].removalStatus, REQUEST_DECISION.PENDING)
    assert.equal(by['CSEN 702'].selectable, true)
    assert.equal(by['CSEN 703'].selectable, true)
    assert.equal(by['DMET 502'].removed, true)
  })
  test('C5: pending and approved extra-hours requests exclude a course; others do not', () => {
    const request = (decision, courses, extra = {}) => ({
      reference: `EH-${decision}`,
      decision,
      items: courses.map((c) => ({ course: c._id })),
      ...extra,
    })
    const list = candidatesFor([c701, c702, c703, d502], {
      extraHoursRequests: [
        request(EXTRA_HOURS_DECISION.PENDING, [c701], { withBachelorProject: true }),
        request(EXTRA_HOURS_DECISION.APPROVED, [c702]),
        request(EXTRA_HOURS_DECISION.REJECTED, [c703]),
        request(EXTRA_HOURS_DECISION.WITHDRAWN, [d502]),
      ],
    })
    const by = Object.fromEntries(list.map((c) => [c.course.code, c]))
    assert.equal(by['CSEN 701'].inExtraHours, true)
    assert.equal(by['CSEN 701'].extraHoursReference, 'EH-pending')
    assert.match(by['CSEN 701'].unavailableReason, /EH-pending \(pending\)/)
    assert.equal(by['CSEN 702'].inExtraHours, true)
    assert.equal(by['CSEN 703'].inExtraHours, false)
    assert.equal(by['DMET 502'].inExtraHours, false)
    assert.deepEqual(EXTRA_HOURS_EXCLUDED, [
      EXTRA_HOURS_DECISION.PENDING,
      EXTRA_HOURS_DECISION.APPROVED,
    ])
  })
  test('selected reflects the saved mandatory entries only', () => {
    const list = candidatesFor([c701, c702], {
      entries: [
        { course: c701, isMandatory: true },
        { course: c702, isMandatory: false },
      ],
    })
    assert.deepEqual(
      list.map((c) => [c.course.code, c.selected]),
      [
        ['CSEN 701', true],
        ['CSEN 702', false],
      ],
    )
  })
})

describe('getRemainingAllowance (exported for req 71)', () => {
  const entry = (c, extra = {}) => ({ course: c, isMandatory: false, ...extra })
  test('splits mandatory and other hours; extra-hours entries are not counted', () => {
    const result = getRemainingAllowance({
      allowance: 28,
      entries: [
        entry(c701, { isMandatory: true }),
        entry(c703),
        entry(d502, { extraHoursRequest: id() }),
      ],
    })
    assert.deepEqual(result, {
      allowance: 28,
      usedMandatory: 5,
      usedOther: 4,
      remaining: 19,
      overBy: 0,
    })
  })
  test('remaining never goes negative; overBy shows the excess', () => {
    const result = getRemainingAllowance({
      allowance: 8,
      entries: [entry(c701, { isMandatory: true }), entry(c702)],
    })
    assert.equal(result.remaining, 0)
    assert.equal(result.overBy, 2)
  })
  test('null allowance gives null remaining', () => {
    const result = getRemainingAllowance({ allowance: null, entries: [entry(c701)] })
    assert.equal(result.remaining, null)
    assert.equal(result.usedOther, 5)
  })
  test('C12: the bachelor project adds BACHELOR_PROJECT_HOURS', () => {
    const result = getRemainingAllowance({
      allowance: 24,
      entries: [],
      bachelorProject: { season: 'winter' },
    })
    assert.equal(result.usedOther, BACHELOR_PROJECT_HOURS)
    assert.equal(result.remaining, 24 - BACHELOR_PROJECT_HOURS)
  })
  test('an entry whose course is missing is a 409, not a silent 0', () => {
    throwsStatus(
      () => getRemainingAllowance({ allowance: 24, entries: [{ course: id() }] }),
      409,
      /missing course/,
    )
  })
})

describe('validateSelection', () => {
  const allCandidates = candidatesFor(ALL)
  test('exactly at the allowance (24 of 24) is accepted', () => {
    const entries = validateSelection({
      courseIds: ids(c701, c702, d502, c901, c903),
      candidates: allCandidates,
      allowance: 24,
    })
    assert.equal(entries.length, 5)
    for (const entry of entries) {
      assert.equal(entry.isMandatory, true)
      assert.deepEqual(entry.slots, [])
      assert.ok(entry.offering)
    }
  })
  test('probation allowance: 26 accepted, 27 (one over) rejected with 400', () => {
    const { allowance, reduced } = getAllowance(3, 3.8)
    assert.equal(allowance, 26)
    assert.equal(reduced, true)
    // 5 + 5 + 4 + 4 + 4 + 4 = 26
    validateSelection({
      courseIds: ids(c701, c702, c703, c901, c903, d901),
      candidates: allCandidates,
      allowance,
    })
    // 5 + 6 + 4 + 4 + 4 + 4 = 27
    throwsStatus(
      () =>
        validateSelection({
          courseIds: ids(c701, d502, c703, c901, c903, d901),
          candidates: allCandidates,
          allowance,
        }),
      400,
      /need 27 hours but the allowance is 26. Remove 1 hour$/,
    )
  })
  test('C6/C9: null allowance blocks saving with 409, even an empty list', () => {
    assert.equal(getAllowance(2, 2.0).allowance, null)
    throwsStatus(
      () => validateSelection({ courseIds: [], candidates: allCandidates, allowance: null }),
      NULL_ALLOWANCE_STATUS,
      /Allowance not defined for this semester/,
    )
  })
  test('duplicate IDs are a 400', () => {
    throwsStatus(
      () =>
        validateSelection({
          courseIds: ids(c701, c701),
          candidates: allCandidates,
          allowance: 24,
        }),
      400,
      /only once/,
    )
  })
  test('an unknown course, or one that is not a candidate, is a 400', () => {
    throwsStatus(
      () =>
        validateSelection({ courseIds: [String(id())], candidates: allCandidates, allowance: 24 }),
      400,
      /not a failed or unattended course/,
    )
  })
  test('not offered, removed and extra-hours candidates are each a 400; all are listed', () => {
    const candidates = buildCandidates({
      records: [c701, c702, c703].map((c) => record(c, FAILED)),
      offerings: [published(c702), published(c703)],
      removals: [{ course: c702._id, status: REQUEST_DECISION.APPROVED }],
      extraHoursRequests: [
        {
          reference: 'EH-0001',
          decision: EXTRA_HOURS_DECISION.PENDING,
          items: [{ course: c703._id }],
        },
      ],
    })
    throwsStatus(
      () => validateSelection({ courseIds: ids(c701), candidates, allowance: 24 }),
      400,
      /^CSEN 701: No offering this term$/,
    )
    throwsStatus(
      () => validateSelection({ courseIds: ids(c702), candidates, allowance: 24 }),
      400,
      /approved removal/,
    )
    throwsStatus(
      () => validateSelection({ courseIds: ids(c703), candidates, allowance: 24 }),
      400,
      /EH-0001, so it can't also be mandatory/,
    )
    assert.throws(
      () => validateSelection({ courseIds: ids(c701, c702, c703), candidates, allowance: 24 }),
      (error) => error.statusCode === 400 && error.errors.length === 3,
    )
  })
  test('pending and rejected removals stay selectable', () => {
    const candidates = candidatesFor([c701, c702], {
      removals: [
        { course: c701._id, status: REQUEST_DECISION.PENDING },
        { course: c702._id, status: REQUEST_DECISION.REJECTED },
      ],
    })
    assert.equal(
      validateSelection({ courseIds: ids(c701, c702), candidates, allowance: 24 }).length,
      2,
    )
  })
  test('existing non-mandatory entries are not returned (the caller keeps them)', () => {
    const entries = validateSelection({
      courseIds: ids(c701),
      candidates: allCandidates,
      allowance: 28,
      otherEntries: [{ course: course('CSEN 704', 4), isMandatory: false }],
    })
    assert.deepEqual(
      entries.map((e) => String(e.course)),
      ids(c701),
    )
  })
  test('C10: a course already in the draft as a non-mandatory entry is a 409', () => {
    throwsStatus(
      () =>
        validateSelection({
          courseIds: ids(c701),
          candidates: allCandidates,
          allowance: 28,
          otherEntries: [{ course: c701, isMandatory: false }],
        }),
      ALREADY_NON_MANDATORY_STATUS,
      /CSEN 701 is already in the draft as another course/,
    )
  })
  test('C13: mandatory within the allowance but with other courses over it is a 409', () => {
    // 5 + 5 mandatory, 6 + 4 other = 20 > 18
    throwsStatus(
      () =>
        validateSelection({
          courseIds: ids(c701, c702),
          candidates: allCandidates,
          allowance: 18,
          otherEntries: [
            { course: course('CSEN 704', 6), isMandatory: false },
            { course: course('CSEN 705', 4), isMandatory: false },
          ],
        }),
      OTHERS_MUST_FIT_STATUS,
      /^Remove 2 hours of other courses first$/,
    )
  })
  test('C13: extra-hours entries do not count toward the allowance', () => {
    const entries = validateSelection({
      courseIds: ids(c701, c702),
      candidates: allCandidates,
      allowance: 10,
      otherEntries: [
        { course: course('CSEN 704', 6), isMandatory: false, extraHoursRequest: id() },
      ],
    })
    assert.equal(entries.length, 2)
  })
  test('an empty selection clears the mandatory courses', () => {
    assert.deepEqual(
      validateSelection({ courseIds: [], candidates: allCandidates, allowance: 24 }),
      [],
    )
  })
})

describe('stale entries and warnings (C4, C11)', () => {
  test('a saved mandatory course that is now removed or passed is stale', () => {
    const candidates = candidatesFor([c701, c702], {
      removals: [{ course: c702._id, status: REQUEST_DECISION.APPROVED }],
    })
    const stale = findStaleMandatory(
      [
        { course: c701, isMandatory: true },
        { course: c702, isMandatory: true },
        { course: c703, isMandatory: true }, // no longer failed (passed later)
        { course: d502, isMandatory: false },
      ],
      candidates,
    )
    assert.deepEqual(
      stale.map((s) => [s.course.code, s.reason]),
      [
        ['CSEN 702', 'An approved removal applies'],
        ['CSEN 703', 'No longer a failed or unattended course'],
      ],
    )
  })
  test('warnings name unpicked offered candidates and a total over the allowance', () => {
    const candidates = candidatesFor(ALL, { entries: [{ course: c701, isMandatory: true }] })
    const warnings = buildWarnings({
      candidates,
      stale: [],
      summary: { allowance: 24, overBy: 0 },
    })
    assert.ok(warnings.includes('CSEN 702 is mandatory but not selected'))
    assert.ok(!warnings.includes('CSEN 701 is mandatory but not selected'))
    assert.ok(warnings.some((w) => /total 32 hours, more than the 24-hour allowance/.test(w)))
  })
})

describe('editBlockReason (C1, C6, C7, C8)', () => {
  const advisor = { _id: id(), role: ROLES.ADVISOR }
  const otherAdvisor = { _id: id(), role: ROLES.ADVISOR }
  const coordinator = { _id: id(), role: ROLES.COORDINATOR }
  const student = { _id: id(), assignedAdvisor: advisor._id }
  const draft = { status: SCHEDULE_STATUS.DRAFT }

  test('assigned Advisor and Coordinator may edit a draft or a reopened draft', () => {
    assert.ok(ONLY_ASSIGNED_ADVISOR)
    assert.deepEqual(EDITABLE, [SCHEDULE_STATUS.DRAFT])
    for (const user of [advisor, coordinator]) {
      for (const schedule of [draft, { ...draft, reopenedAt: new Date() }]) {
        assert.equal(editBlockReason({ user, student, schedule, allowance: 28 }), null)
      }
    }
  })
  test('another Advisor, or an Advisor for an unassigned student, may not', () => {
    assert.equal(
      editBlockReason({ user: otherAdvisor, student, schedule: draft, allowance: 28 }),
      MESSAGES.NOT_ASSIGNED_ADVISOR,
    )
    assert.equal(
      editBlockReason({
        user: advisor,
        student: { _id: id() },
        schedule: draft,
        allowance: 28,
      }),
      MESSAGES.NO_ASSIGNED_ADVISOR,
    )
    assert.equal(
      editBlockReason({
        user: { _id: id(), role: ROLES.ADMINISTRATOR },
        student,
        schedule: draft,
        allowance: 28,
      }),
      MESSAGES.ROLE_NOT_ALLOWED,
    )
  })
  test('no draft, a non-draft status and a null allowance each explain why', () => {
    const user = coordinator
    assert.equal(
      editBlockReason({ user, student, schedule: null, allowance: 28 }),
      MESSAGES.NO_DRAFT,
    )
    assert.match(
      editBlockReason({
        user,
        student,
        schedule: { status: SCHEDULE_STATUS.READY_FOR_STUDENT_REVIEW },
        allowance: 28,
      }),
      /ready for student review/,
    )
    assert.match(
      editBlockReason({
        user,
        student,
        schedule: { status: SCHEDULE_STATUS.PROCESSED },
        allowance: 28,
      }),
      /processed/,
    )
    assert.equal(
      editBlockReason({ user, student, schedule: draft, allowance: null }),
      MESSAGES.NULL_ALLOWANCE,
    )
  })
})
