import assert from 'node:assert/strict'
import { test } from 'node:test'
import mongoose from 'mongoose'
import {
  COURSE_RECORD_STATUS,
  COURSE_TYPES,
  EXTRA_HOURS_DECISION,
  MAJORS,
  PUBLICATION_STATUS,
  REQUEST_DECISION,
  ROLES,
  SEASONS,
} from '../constants/index.js'
import {
  ADMIN_FORBIDDEN,
  APPROVED_REMOVAL_EXCLUDES,
  COREQUISITES_SUPPORTED,
  ELIGIBLE_COURSE_ROLES,
  EXCLUDE_EXTRA_HOURS_COURSES,
  EXCLUDE_MANDATORY_CANDIDATES,
  PREREQ_MUST_BE_PASSED,
  REASONS,
  REASON_ORDER,
  SEMESTER_PROGRESSION_MAX_AHEAD,
  ADVISING_ELECTIVES_EARLY,
  ELECTIVE_ORIGIN_SEMESTERS,
  ELECTIVE_PARITY_MUST_MATCH,
  ELECTIVE_RULES,
  SHOW_EVEN_IF_ALLOWANCE_FULL,
  UNDECLARED_MAJOR_MESSAGE,
  buildEligibleCourses,
  electiveOrigin,
  fitsRemaining,
  placementOf,
  toDraftInfo,
  toStudentInfo,
  toTermInfo,
} from './eligible-courses.service.js'

// Req 70 (Mohy): pure rules, no database.
const id = () => new mongoose.Types.ObjectId()
const { FAILED, PASSED, CURRENT, UNATTENDED } = COURSE_RECORD_STATUS
const { CSEN, DMET } = MAJORS

const course = (code, { semester = 7, hours = 4, prereqs = [], ...rest } = {}) => ({
  _id: id(),
  code,
  name: `${code} name`,
  creditHours: hours,
  courseType: COURSE_TYPES.CORE,
  curriculum: [{ major: CSEN, semester }],
  offeringSeasons: [SEASONS.WINTER],
  prerequisites: prereqs,
  ...rest,
})
const published = (c) => ({
  _id: id(),
  course: c._id,
  publicationStatus: PUBLICATION_STATUS.PUBLISHED,
})
const draftOffering = (c) => ({
  _id: id(),
  course: c._id,
  publicationStatus: PUBLICATION_STATUS.DRAFT,
})
const record = (c, status) => ({ _id: id(), course: c, status, academicYear: '2025/2026' })

function run({ courses, offerings, semester = 7, ...rest }) {
  return buildEligibleCourses({
    major: CSEN,
    semester,
    termSeason: SEASONS.WINTER,
    courses,
    offerings: offerings ?? courses.map(published),
    ...rest,
  })
}
const excludedCode = (result, code) => result.excluded.find((c) => c.code === code)
const eligibleCode = (result, code) => result.courses.find((c) => c.code === code)

test('D1–D9 are named constants with the agreed values', () => {
  assert.equal(PREREQ_MUST_BE_PASSED, true)
  assert.equal(SEMESTER_PROGRESSION_MAX_AHEAD, 0)
  assert.equal(EXCLUDE_MANDATORY_CANDIDATES, true)
  assert.equal(EXCLUDE_EXTRA_HOURS_COURSES, true)
  assert.equal(APPROVED_REMOVAL_EXCLUDES, true)
  assert.equal(SHOW_EVEN_IF_ALLOWANCE_FULL, true)
  assert.equal(ADMIN_FORBIDDEN, true)
  assert.deepEqual([...ELIGIBLE_COURSE_ROLES], [ROLES.ADVISOR, ROLES.COORDINATOR])
  assert.equal(UNDECLARED_MAJOR_MESSAGE, 'Major not declared')
  assert.equal(COREQUISITES_SUPPORTED, false)
})

test('an offered, unattempted course in the plan with passed prerequisites is eligible', () => {
  const pre = course('CSEN 601', { semester: 6 })
  const target = course('CSEN 702', { prereqs: [pre] })
  const result = run({
    courses: [target, pre],
    offerings: [published(target)],
    records: [record(pre, PASSED)],
  })
  const row = eligibleCode(result, 'CSEN 702')
  assert.ok(row)
  assert.deepEqual(Object.keys(row).sort(), [
    'code',
    'courseId',
    'courseType',
    'creditHours',
    'curriculumSemester',
    'fitsRemaining',
    'inDraft',
    'name',
    'offeringId',
    'prerequisites',
  ])
  assert.deepEqual(row.prerequisites, ['CSEN 601'])
  assert.equal(row.curriculumSemester, 7)
  assert.equal(row.inDraft, false)
  assert.equal(row.fitsRemaining, null)
})

test('offering reasons: other season, no offering, unpublished (C3 order)', () => {
  const spring = course('CSEN 602', { semester: 6, offeringSeasons: [SEASONS.SPRING] })
  const none = course('CSEN 704')
  const draft = course('CSEN 501', { semester: 5 })
  const result = run({ courses: [spring, none, draft], offerings: [draftOffering(draft)] })
  assert.equal(excludedCode(result, 'CSEN 602').reasonCode, REASONS.NOT_OFFERED_SEASON)
  assert.equal(excludedCode(result, 'CSEN 602').reason, 'Not offered in Winter')
  assert.equal(excludedCode(result, 'CSEN 704').reasonCode, REASONS.NO_OFFERING_THIS_TERM)
  assert.equal(excludedCode(result, 'CSEN 501').reasonCode, REASONS.NOT_PUBLISHED)
  assert.equal(result.courses.length, 0)
})

test('completed (including failed then passed) → COMPLETED', () => {
  const a = course('CSEN 701')
  const b = course('CSEN 703')
  const result = run({
    courses: [a, b],
    records: [record(a, PASSED), record(b, FAILED), record(b, PASSED)],
  })
  assert.equal(excludedCode(result, 'CSEN 701').reasonCode, REASONS.COMPLETED)
  assert.equal(excludedCode(result, 'CSEN 703').reasonCode, REASONS.COMPLETED)
})

test('failed or unattended → MANDATORY; an approved removal → REMOVAL_APPROVED (D3, D5)', () => {
  const failed = course('CSEN 701')
  const unattended = course('CSEN 703')
  const removed = course('CSEN 704')
  const pending = course('DMET 502')
  const term = id()
  const result = run({
    courses: [failed, unattended, removed, pending],
    records: [
      record(failed, FAILED),
      record(unattended, UNATTENDED),
      record(removed, FAILED),
      record(pending, FAILED),
    ],
    removals: [
      { course: removed._id, term, status: REQUEST_DECISION.APPROVED },
      { course: pending._id, term, status: REQUEST_DECISION.PENDING },
    ],
  })
  assert.equal(excludedCode(result, 'CSEN 701').reasonCode, REASONS.MANDATORY)
  assert.equal(excludedCode(result, 'CSEN 701').reason, 'Handled in Mandatory courses')
  assert.equal(excludedCode(result, 'CSEN 703').reasonCode, REASONS.MANDATORY)
  assert.equal(excludedCode(result, 'CSEN 704').reasonCode, REASONS.REMOVAL_APPROVED)
  assert.equal(excludedCode(result, 'DMET 502').reasonCode, REASONS.MANDATORY)
})

test('in progress → IN_PROGRESS; an in-progress prerequisite is not met (D1)', () => {
  const pre = course('CSEN 601', { semester: 6 })
  const target = course('CSEN 702', { prereqs: [pre] })
  const result = run({
    courses: [target, pre],
    offerings: [published(target), published(pre)],
    records: [record(pre, CURRENT)],
    semester: 7,
  })
  assert.equal(excludedCode(result, 'CSEN 601').reasonCode, REASONS.IN_PROGRESS)
  const row = excludedCode(result, 'CSEN 702')
  assert.equal(row.reasonCode, REASONS.PREREQ_UNMET)
  assert.equal(row.reason, 'Prerequisites not passed: CSEN 601')
})

test('PREREQ_UNMET lists every missing code; a draft prerequisite does not count (D1)', () => {
  const p1 = course('CSEN 601', { semester: 6 })
  const p2 = course('CSEN 301', { semester: 3 })
  const target = course('CSEN 702', { prereqs: [p1, p2] })
  const result = run({
    courses: [target],
    entries: [{ course: p1, isMandatory: false }],
  })
  assert.equal(
    excludedCode(result, 'CSEN 702').reason,
    'Prerequisites not passed: CSEN 601, CSEN 301',
  )
})

test('SEMESTER_AHEAD at semester + 1, allowed at the same semester and below (D2)', () => {
  const same = course('CSEN 701', { semester: 7 })
  const ahead = course('CSEN 901', { semester: 8 })
  const below = course('CSEN 501', { semester: 5 })
  const result = run({ courses: [same, ahead, below], semester: 7 })
  assert.ok(eligibleCode(result, 'CSEN 701'))
  assert.ok(eligibleCode(result, 'CSEN 501'))
  const row = excludedCode(result, 'CSEN 901')
  assert.equal(row.reasonCode, REASONS.SEMESTER_AHEAD)
  assert.equal(row.reason, "Curriculum semester 8 is after the student's semester 7")
})

// Electives (Confirmed by Mohy, pending TA): early allowed, parity must match.
const elective = (code, semester, extra = {}) =>
  course(code, {
    courseType: COURSE_TYPES.ELECTIVE,
    offeringSeasons: [SEASONS.WINTER, SEASONS.SPRING],
    curriculum: [
      { major: CSEN, semester },
      { major: DMET, semester },
    ],
    ...extra,
  })
const electiveReason = (c, semester, extra = {}) => {
  const result = run({ courses: [c], semester, ...extra })
  return eligibleCode(result, c.code) ? 'eligible' : excludedCode(result, c.code).reasonCode
}

test('elective constants: origins 9 and 10, early, parity', () => {
  assert.deepEqual([...ELECTIVE_ORIGIN_SEMESTERS], [9, 10])
  assert.equal(ADVISING_ELECTIVES_EARLY, true)
  assert.equal(ELECTIVE_PARITY_MUST_MATCH, true)
  assert.deepEqual(ELECTIVE_RULES, { early: true, parity: true })
  assert.equal(
    REASON_ORDER.indexOf(REASONS.ELECTIVE_PARITY),
    REASON_ORDER.indexOf(REASONS.SEMESTER_AHEAD) + 1,
  )
})

const ODD = [1, 3, 5, 7, 9, 11]
const EVEN = [2, 4, 6, 8, 10, 12]

test('origin 9: odd semesters 1–11 eligible, even 2–12 → ELECTIVE_PARITY', () => {
  const c = elective('CSEN 913', 9)
  for (const semester of ODD) assert.equal(electiveReason(c, semester), 'eligible', `${semester}`)
  for (const semester of EVEN) {
    assert.equal(electiveReason(c, semester), REASONS.ELECTIVE_PARITY, `${semester}`)
  }
  const row = excludedCode(run({ courses: [c], semester: 8 }), 'CSEN 913')
  assert.equal(row.reason, 'Elective for odd semesters (origin 9); student is in semester 8')
  assert.deepEqual(
    row.allReasons.map((r) => r.reasonCode),
    [REASONS.ELECTIVE_PARITY],
  )
})

test('origin 10: even semesters eligible, odd → ELECTIVE_PARITY', () => {
  const c = elective('CSEN 1090', 10)
  for (const semester of EVEN) assert.equal(electiveReason(c, semester), 'eligible', `${semester}`)
  for (const semester of ODD) {
    assert.equal(electiveReason(c, semester), REASONS.ELECTIVE_PARITY, `${semester}`)
  }
  assert.equal(
    excludedCode(run({ courses: [c], semester: 9 }), 'CSEN 1090').reason,
    'Elective for even semesters (origin 10); student is in semester 9',
  )
})

test('null origin: every semester 1–12 eligible', () => {
  const c = elective('CSEN 911', null)
  for (const semester of [...ODD, ...EVEN]) {
    assert.equal(electiveReason(c, semester), 'eligible', `${semester}`)
  }
  assert.equal(
    eligibleCode(run({ courses: [c], semester: 8 }), 'CSEN 911').curriculumSemester,
    null,
  )
})

test('any other recommended semester is treated as null (either origin)', () => {
  assert.equal(electiveOrigin(7), null)
  assert.equal(electiveOrigin(null), null)
  assert.equal(electiveOrigin(9), 9)
  assert.equal(electiveOrigin(10), 10)
  assert.equal(electiveOrigin(8), null)
  const c = elective('CSEN 916', 7)
  for (const semester of [2, 7, 8]) assert.equal(electiveReason(c, semester), 'eligible')
})

test('the origin never comes from the code: null-semester CSEN 1090 and CSEN 911 allow any semester', () => {
  for (const code of ['CSEN 1090', 'CSEN 911']) {
    const c = elective(code, null)
    for (const semester of [...ODD, ...EVEN]) {
      assert.equal(electiveReason(c, semester), 'eligible', `${code} semester ${semester}`)
    }
  }
  // A 10xx code with semester 9 is origin 9; a 9xx code with semester 10 is origin 10.
  assert.equal(electiveReason(elective('CSEN 1090', 9), 8), REASONS.ELECTIVE_PARITY)
  assert.equal(electiveReason(elective('CSEN 914', 10), 8), 'eligible')
  assert.equal(electiveReason(elective('CSEN 914', 10), 9), REASONS.ELECTIVE_PARITY)
})

test('an invalid student semester allows electives; core keeps its behaviour', () => {
  const c = elective('CSEN 913', 9)
  assert.equal(electiveReason(c, null), 'eligible')
  assert.equal(electiveReason(c, 'x'), 'eligible')
  // Unchanged non-elective behaviour: a null semester compares as 0.
  assert.equal(electiveReason(course('CSEN 701', { semester: 7 }), null), REASONS.SEMESTER_AHEAD)
})

test('a core course later in the plan is still SEMESTER_AHEAD', () => {
  assert.equal(electiveReason(course('CSEN 901', { semester: 9 }), 7), REASONS.SEMESTER_AHEAD)
})

test('an elective still needs passed prerequisites and a published offering', () => {
  const pre = course('CSEN 602', { semester: 6 })
  const withPre = elective('CSEN 913', 9, { prerequisites: [pre] })
  assert.equal(electiveReason(withPre, 7), REASONS.PREREQ_UNMET)
  const unoffered = elective('CSEN 915', null)
  assert.equal(electiveReason(unoffered, 7, { offerings: [] }), REASONS.NO_OFFERING_THIS_TERM)
  assert.equal(
    electiveReason(unoffered, 7, { offerings: [draftOffering(unoffered)] }),
    REASONS.NOT_PUBLISHED,
  )
})

test('ADVISING_ELECTIVES_EARLY = false → origin 9 in semester 7 is SEMESTER_AHEAD', () => {
  const c = elective('CSEN 913', 9)
  const rules = { ...ELECTIVE_RULES, early: false }
  assert.equal(electiveReason(c, 7, { rules }), REASONS.SEMESTER_AHEAD)
  assert.equal(electiveReason(c, 9, { rules }), 'eligible')
})

test('ELECTIVE_PARITY_MUST_MATCH = false → semester 8 is eligible for origin 9', () => {
  const c = elective('CSEN 913', 9)
  assert.equal(electiveReason(c, 8, { rules: { ...ELECTIVE_RULES, parity: false } }), 'eligible')
})

test('an elective restricted to one major in the model is NOT_IN_PLAN for the other', () => {
  const dmetOnly = elective('DMET 913', 9, { curriculum: [{ major: DMET, semester: 9 }] })
  assert.equal(electiveReason(dmetOnly, 7), REASONS.NOT_IN_PLAN)
})

test('an offered course of another major → NOT_IN_PLAN; humanities for both majors are in the plan', () => {
  const dmetOnly = course('DMET 702', { curriculum: [{ major: DMET, semester: 7 }] })
  const huma = course('DE 101', {
    semester: 1,
    courseType: COURSE_TYPES.HUMA,
    curriculum: [
      { major: CSEN, semester: 1 },
      { major: DMET, semester: 1 },
    ],
  })
  const result = run({ courses: [dmetOnly, huma] })
  assert.equal(excludedCode(result, 'DMET 702').reasonCode, REASONS.NOT_IN_PLAN)
  assert.equal(excludedCode(result, 'DMET 702').reason, 'Not in the CSEN study plan')
  assert.equal(excludedCode(result, 'DMET 702').curriculumSemester, null)
  assert.ok(eligibleCode(result, 'DE 101'))
})

test('a course in a pending or approved extra-hours request → IN_EXTRA_HOURS (D4); rejected is ignored', () => {
  const pending = course('CSEN 701')
  const approved = course('CSEN 703')
  const rejected = course('CSEN 704')
  const result = run({
    courses: [pending, approved, rejected],
    extraHoursRequests: [
      {
        reference: 'EH-0001',
        decision: EXTRA_HOURS_DECISION.PENDING,
        withBachelorProject: true,
        items: [{ course: pending._id }],
      },
      {
        reference: 'EH-0002',
        decision: EXTRA_HOURS_DECISION.APPROVED,
        items: [{ course: approved._id }],
      },
      {
        reference: 'EH-0003',
        decision: EXTRA_HOURS_DECISION.REJECTED,
        items: [{ course: rejected._id }],
      },
    ],
  })
  assert.equal(excludedCode(result, 'CSEN 701').reasonCode, REASONS.IN_EXTRA_HOURS)
  assert.equal(excludedCode(result, 'CSEN 701').reason, 'In extra-hours request EH-0001 (pending)')
  assert.equal(excludedCode(result, 'CSEN 703').reasonCode, REASONS.IN_EXTRA_HOURS)
  assert.ok(eligibleCode(result, 'CSEN 704'))
})

test('the first failing reason is reported, and allReasons keeps the order', () => {
  const pre = course('CSEN 601', { semester: 6 })
  const target = course('CSEN 902', {
    semester: 9,
    prereqs: [pre],
    offeringSeasons: [SEASONS.SPRING],
    curriculum: [{ major: DMET, semester: 9 }],
  })
  const result = run({
    courses: [target],
    offerings: [],
    records: [record(target, FAILED), record(target, CURRENT)],
    removals: [{ course: target._id, status: REQUEST_DECISION.APPROVED }],
    extraHoursRequests: [
      {
        reference: 'EH-0009',
        decision: EXTRA_HOURS_DECISION.PENDING,
        items: [{ course: target._id }],
      },
    ],
  })
  // Not offered and not in the student's plan: not listed at all.
  assert.equal(excludedCode(result, 'CSEN 902'), undefined)
  // In the plan: every reason in order. MANDATORY is absent because the approved
  // removal ends the obligation (D5).

  const planned = { ...target, curriculum: [{ major: CSEN, semester: 9 }] }
  const again = run({
    courses: [planned],
    offerings: [],
    records: [record(planned, FAILED), record(planned, CURRENT)],
    removals: [{ course: planned._id, status: REQUEST_DECISION.APPROVED }],
    extraHoursRequests: [
      {
        reference: 'EH-0009',
        decision: EXTRA_HOURS_DECISION.PENDING,
        items: [{ course: planned._id }],
      },
    ],
  })
  const row = excludedCode(again, 'CSEN 902')
  assert.equal(row.reasonCode, REASONS.NOT_OFFERED_SEASON)
  const codes = row.allReasons.map((r) => r.reasonCode)
  assert.deepEqual(codes, [
    REASONS.NOT_OFFERED_SEASON,
    REASONS.IN_PROGRESS,
    REASONS.PREREQ_UNMET,
    REASONS.SEMESTER_AHEAD,
    REASONS.IN_EXTRA_HOURS,
    REASONS.REMOVAL_APPROVED,
  ])
  // Sorted the same way as REASON_ORDER.
  assert.deepEqual(
    codes,
    REASON_ORDER.filter((code) => codes.includes(code)),
  )
})

test('excluded covers only offered or in-plan courses (no catalogue dump)', () => {
  const dmetUnoffered = course('DMET 703', { curriculum: [{ major: DMET, semester: 7 }] })
  const result = run({ courses: [dmetUnoffered], offerings: [] })
  assert.equal(result.courses.length + result.excluded.length, 0)
})

test('a non-mandatory draft entry stays eligible with inDraft; mandatory and extra-hours entries do not set it', () => {
  const other = course('CSEN 704')
  const ehCourse = course('CSEN 701')
  const result = run({
    courses: [other, ehCourse],
    entries: [
      { course: other, isMandatory: false },
      { course: ehCourse, isMandatory: false, extraHoursRequest: id() },
    ],
    remaining: 0,
  })
  const row = eligibleCode(result, 'CSEN 704')
  assert.equal(row.inDraft, true)
  assert.equal(row.fitsRemaining, true)
  assert.equal(eligibleCode(result, 'CSEN 701').inDraft, false)
})

test('fitsRemaining at remaining = hours − 1, = hours, = hours + 1, and null allowance', () => {
  assert.equal(fitsRemaining({ creditHours: 4, remaining: 3 }), false)
  assert.equal(fitsRemaining({ creditHours: 4, remaining: 4 }), true)
  assert.equal(fitsRemaining({ creditHours: 4, remaining: 5 }), true)
  assert.equal(fitsRemaining({ creditHours: 4, remaining: null }), null)
  assert.equal(fitsRemaining({ creditHours: 4, remaining: 0, inDraft: true }), true)
  const c = course('CSEN 704', { hours: 4 })
  assert.equal(eligibleCode(run({ courses: [c], remaining: 3 }), 'CSEN 704').fitsRemaining, false)
  assert.equal(eligibleCode(run({ courses: [c], remaining: 4 }), 'CSEN 704').fitsRemaining, true)
  assert.equal(eligibleCode(run({ courses: [c], remaining: 5 }), 'CSEN 704').fitsRemaining, true)
})

test('a full allowance still lists the courses (D6)', () => {
  const a = course('CSEN 701', { hours: 5 })
  const b = course('CSEN 704', { hours: 4 })
  const result = run({ courses: [a, b], remaining: 0 })
  assert.equal(result.courses.length, 2)
  assert.ok(result.courses.every((c) => c.fitsRemaining === false))
})

test('sorted by curriculum semester, then code; no-semester courses last', () => {
  const elective = course('CSEN 911', { curriculum: [{ major: CSEN, semester: null }] })
  const result = run({
    courses: [
      course('CSEN 704'),
      elective,
      course('CSEN 501', { semester: 5 }),
      course('CSEN 701'),
    ],
  })
  assert.deepEqual(
    result.courses.map((c) => c.code),
    ['CSEN 501', 'CSEN 701', 'CSEN 704', 'CSEN 911'],
  )
})

test('placementOf distinguishes no placement, no fixed semester and a semester', () => {
  const c = course('X 1', { curriculum: [{ major: CSEN, semester: null }] })
  assert.equal(placementOf(c, DMET), undefined)
  assert.equal(placementOf(c, CSEN), null)
  assert.equal(placementOf(course('X 2', { semester: 3 }), CSEN), 3)
})

test('response shapes are allow-listed', () => {
  const student = {
    _id: id(),
    studentId: '70-70001',
    fullName: 'Req 70 Normal',
    currentSemester: 7,
    major: CSEN,
    email: 'x@student.guc.edu.eg',
    gpa: 2.1,
  }
  assert.deepEqual(Object.keys(toStudentInfo(student)), [
    '_id',
    'studentId',
    'name',
    'semester',
    'major',
  ])
  const term = {
    _id: id(),
    academicYear: '2026/2027',
    season: SEASONS.WINTER,
    termStart: new Date(),
  }
  assert.equal(toTermInfo(term).name, 'Winter 2026/2027')
  assert.deepEqual(toDraftInfo(null), { exists: false, status: null, reopened: false })
  assert.deepEqual(toDraftInfo({ status: 'draft', reopenedAt: new Date() }), {
    exists: true,
    status: 'draft',
    reopened: true,
  })
})
