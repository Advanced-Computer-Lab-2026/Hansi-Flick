import assert from 'node:assert/strict'
import { afterEach, mock, test } from 'node:test'
import mongoose from 'mongoose'
import {
  COURSE_RECORD_STATUS,
  EXTRA_HOURS_DECISION,
  PUBLICATION_STATUS,
  REQUEST_DECISION,
  ROLES,
  SEASONS,
} from '../../constants/index.js'
import { AcademicRecord, User } from '../../models/index.js'
import { getAllowance } from '../../services/advising-details.service.js'
import { REASONS, buildEligibleCourses } from '../../services/eligible-courses.service.js'
import { getRemainingAllowance } from '../../services/mandatory-courses.service.js'
import { CURRICULUM, ELECTIVES } from '../data/curriculum.js'
import {
  REQ70_ELECTIVE_ORIGINS,
  REQ70_FIXTURE_ELECTIVE,
  REQ70_STUDENTS,
  recordDocs,
  req70Email,
  req70Name,
  studentDoc,
  termBefore,
} from './mohy-eligible-courses.js'

// Req 70 (Mohy). No database: the fixtures are built from the real curriculum and
// base.js's winter offerings, validated by the real schemas, then run through the
// service's own pure function, so each fixture's promised reason is checked.
afterEach(() => mock.restoreAll())

const id = () => new mongoose.Types.ObjectId()
// Base.js current-term (winter) offerings.
const PUBLISHED = [
  'MATH 301',
  'PHYSp 301',
  'PHYSt 301',
  'ELCT 301',
  'CSEN 301',
  'RPW 401',
  'DE 303',
  'MATH 501',
  'DMET 501',
  'CSEN 501',
  'CSEN 503',
  'CSEN 605',
  'CSEN 502',
  'CSEN 701',
  'CSEN 702',
  'CSEN 703',
  'DMET 502',
  'CSEN 704',
  'DMET 702',
  'DMET 703',
  'DMET 704',
  'DMET 706',
  'CSEN 901',
  'DMET 901',
  'CSEN 903',
  'CSEN 911',
  'CSEN 913',
  'CSEN 914',
  'DMET 913',
  'CSEN 1090',
]
const UNPUBLISHED = ['DE 101', 'PHYS 101']

// The catalogue as base.js creates it: offeringSeasons from the semester parity.
// Plus this module's elective changes: CSEN 911 origin 9 and the fixture elective.
const specs = [
  ...CURRICULUM,
  ...ELECTIVES.map((spec) =>
    REQ70_ELECTIVE_ORIGINS[spec.code]
      ? {
          ...spec,
          curriculum: spec.curriculum.map((p) => ({
            ...p,
            semester: REQ70_ELECTIVE_ORIGINS[spec.code],
          })),
        }
      : spec,
  ),
  { ...REQ70_FIXTURE_ELECTIVE },
]
const courses = Object.fromEntries(
  specs.map((spec) => {
    const semester = spec.curriculum.find((p) => p.semester)?.semester
    return [
      spec.code,
      {
        ...spec,
        _id: id(),
        offeringSeasons: semester
          ? [semester % 2 ? SEASONS.WINTER : SEASONS.SPRING]
          : [SEASONS.WINTER, SEASONS.SPRING],
      },
    ]
  }),
)
for (const course of Object.values(courses)) {
  course.prerequisites = course.prerequisites.map((code) => ({ _id: courses[code]._id, code }))
}
const offeringFor = (code, publicationStatus) => ({
  _id: id(),
  course: courses[code]._id,
  publicationStatus,
})
const offerings = [
  ...PUBLISHED.map((code) => offeringFor(code, PUBLICATION_STATUS.PUBLISHED)),
  ...UNPUBLISHED.map((code) => offeringFor(code, PUBLICATION_STATUS.DRAFT)),
]
const advisors = { rania: { _id: id() }, omar: { _id: id() } }
const byCode = (code) => courses[code]

function evaluate(spec) {
  const student = { _id: id() }
  const records = recordDocs(spec, { student, courses }).map((doc) => ({
    ...doc,
    course: Object.values(courses).find((c) => c._id.equals(doc.course)),
  }))
  const entries = [
    ...(spec.mandatoryEntries ?? []).map((code) => ({ course: byCode(code), isMandatory: true })),
    ...(spec.otherEntries ?? []).map((code) => ({ course: byCode(code), isMandatory: false })),
  ]
  const { allowance } = getAllowance(spec.semester, 2.4)
  const summary = getRemainingAllowance({ allowance, entries })
  const result = buildEligibleCourses({
    major: spec.major ?? 'CSEN',
    semester: spec.semester,
    termSeason: SEASONS.WINTER,
    courses: Object.values(courses),
    offerings,
    records,
    removals: (spec.removals ?? []).map(([code, status]) => ({ course: byCode(code)._id, status })),
    extraHoursRequests: (spec.extraHours ?? []).map((item) => ({
      reference: 'EH-0070',
      decision: item.decision,
      items: [{ course: byCode(item.code)._id }],
    })),
    entries,
    remaining: summary.remaining,
  })
  return { ...result, summary }
}
const fixture = (label) => REQ70_STUDENTS.find((spec) => spec.label === label)
const reasonOf = (result, code) => result.excluded.find((c) => c.code === code)?.reasonCode
const eligible = (result, code) => result.courses.find((c) => c.code === code)

test('fixtures: IDs 70-70001…019, req70 emails, "Req 70" names, unique', () => {
  assert.equal(REQ70_STUDENTS.length, 19)
  REQ70_STUDENTS.forEach((spec, index) => {
    assert.equal(spec.studentId, `70-700${String(index + 1).padStart(2, '0')}`)
  })
  assert.equal(new Set(REQ70_STUDENTS.map((s) => s.label)).size, 19)
  assert.equal(req70Email('normal'), 'req70.normal@student.guc.edu.eg')
  assert.equal(req70Name('prereq-met'), 'Req 70 Prereq met')
})

test('every student and academic record passes the real schema validation', async () => {
  for (const spec of REQ70_STUDENTS) {
    const user = new User(studentDoc(spec, { passwordHash: 'x'.repeat(60), advisors }))
    mock.method(User, 'exists', async () => null)
    await user.validate()
    assert.equal(user.role, ROLES.ADVISING_STUDENT)
    for (const doc of recordDocs(spec, { student: user, courses })) {
      await new AcademicRecord(doc).validate()
    }
  }
})

test('termBefore walks back from winter 2026/2027', () => {
  assert.deepEqual(termBefore(1), { academicYear: '2025/2026', season: 'spring' })
  assert.deepEqual(termBefore(2), { academicYear: '2025/2026', season: 'winter' })
  assert.deepEqual(termBefore(3), { academicYear: '2024/2025', season: 'spring' })
})

test('001 normal: several eligible courses', () => {
  const result = evaluate(fixture('normal'))
  const codes = result.courses.map((c) => c.code)
  for (const code of ['CSEN 701', 'CSEN 702', 'CSEN 703', 'CSEN 704', 'DMET 502']) {
    assert.ok(codes.includes(code), code)
  }
  assert.equal(reasonOf(result, 'DMET 706'), REASONS.NOT_IN_PLAN)
  // DMET 702 is also outside the plan, but its unmet prerequisites (rule 5) come first.
  assert.equal(reasonOf(result, 'DMET 702'), REASONS.PREREQ_UNMET)
  assert.equal(reasonOf(result, 'CSEN 901'), REASONS.SEMESTER_AHEAD)
  // Passed plan courses with no offering: the offering reason comes before COMPLETED.
  assert.equal(reasonOf(result, 'CSEN 602'), REASONS.NOT_OFFERED_SEASON)
  assert.equal(reasonOf(result, 'CSEN 102'), REASONS.NO_OFFERING_THIS_TERM)
  assert.equal(result.summary.remaining, 28)
})

test('002 completed course excluded', () => {
  assert.equal(reasonOf(evaluate(fixture('completed')), 'CSEN 701'), REASONS.COMPLETED)
})

test('003 prereq unmet vs 004 prereq met (CSEN 702)', () => {
  assert.equal(reasonOf(evaluate(fixture('prereq-unmet')), 'CSEN 702'), REASONS.PREREQ_UNMET)
  assert.ok(eligible(evaluate(fixture('prereq-met')), 'CSEN 702'))
})

test('005 prereq in progress does not count (D1)', () => {
  const result = evaluate(fixture('prereq-in-progress'))
  assert.equal(reasonOf(result, 'CSEN 702'), REASONS.PREREQ_UNMET)
  const pre = result.excluded.find((c) => c.code === 'CSEN 601')
  assert.ok(pre.allReasons.some((r) => r.reasonCode === REASONS.IN_PROGRESS))
})

test('006 other season and draft offering', () => {
  const result = evaluate(fixture('season-and-draft-offering'))
  assert.equal(reasonOf(result, 'CSEN 602'), REASONS.NOT_OFFERED_SEASON)
  assert.equal(reasonOf(result, 'DE 101'), REASONS.NOT_PUBLISHED)
})

test('007 mandatory, approved removal (D5), pending removal still mandatory', () => {
  const result = evaluate(fixture('mandatory-and-removals'))
  assert.equal(reasonOf(result, 'CSEN 703'), REASONS.MANDATORY)
  assert.equal(reasonOf(result, 'CSEN 704'), REASONS.REMOVAL_APPROVED)
  assert.equal(reasonOf(result, 'CSEN 701'), REASONS.MANDATORY)
  assert.deepEqual(fixture('mandatory-and-removals').removals, [
    ['CSEN 704', REQUEST_DECISION.APPROVED],
    ['CSEN 701', REQUEST_DECISION.PENDING],
  ])
})

test('008 pending extra-hours course (D4)', () => {
  assert.equal(fixture('extra-hours').extraHours[0].decision, EXTRA_HOURS_DECISION.PENDING)
  assert.equal(reasonOf(evaluate(fixture('extra-hours')), 'CSEN 704'), REASONS.IN_EXTRA_HOURS)
})

test('009 non-mandatory draft entry → inDraft', () => {
  const result = evaluate(fixture('in-draft'))
  assert.equal(eligible(result, 'CSEN 704').inDraft, true)
  assert.equal(result.summary.usedOther, 4)
})

test('010 mandatory fills the allowance: every course fitsRemaining false', () => {
  const result = evaluate(fixture('allowance-full'))
  assert.equal(result.summary.allowance, 28)
  assert.equal(result.summary.usedMandatory, 28)
  assert.equal(result.summary.remaining, 0)
  assert.ok(result.courses.length > 0)
  assert.ok(result.courses.every((c) => c.fitsRemaining === false))
  assert.ok(result.courses.every((c) => c.courseType === 'elective'))
})

test('016–019 electives: origin 9 odd only, origin 10 even only, no origin any', () => {
  assert.ok(eligible(evaluate(fixture('elective-odd')), 'CSEN 911'))
  const parity = evaluate(fixture('elective-parity'))
  assert.equal(reasonOf(parity, 'CSEN 911'), REASONS.ELECTIVE_PARITY)
  assert.equal(
    parity.excluded.find((c) => c.code === 'CSEN 911').reason,
    'Elective for odd semesters (origin 9); student is in semester 8',
  )
  const ten = evaluate(fixture('elective-semester-10'))
  assert.equal(reasonOf(ten, 'CSEN 911'), REASONS.ELECTIVE_PARITY)
  assert.ok(eligible(ten, 'DMET 913'))
  assert.ok(eligible(evaluate(fixture('elective-origin-10')), 'CSEN 1090'))
  assert.equal(reasonOf(evaluate(fixture('elective-odd')), 'CSEN 1090'), REASONS.ELECTIVE_PARITY)
})

test('011 semester 2: no-origin and origin-10 electives without prerequisites are eligible', () => {
  const result = evaluate(fixture('semester-2'))
  assert.ok(eligible(result, 'DMET 913'))
  assert.ok(eligible(result, 'CSEN 1090'))
  assert.equal(reasonOf(result, 'CSEN 911'), REASONS.PREREQ_UNMET)
})

test('011 semester 2: remaining null', () => {
  const result = evaluate(fixture('semester-2'))
  assert.equal(result.summary.remaining, null)
  assert.ok(result.courses.every((c) => c.fitsRemaining === null))
})

test('012 undeclared major, 013 other advisor, 014 no draft', () => {
  assert.equal(fixture('undeclared').major, 'undeclared')
  assert.equal(fixture('other-advisor').advisor, 'omar')
  assert.equal(fixture('no-draft').schedule, undefined)
  assert.ok(evaluate(fixture('no-draft')).courses.length > 0)
})

test('015 semester ahead', () => {
  assert.equal(reasonOf(evaluate(fixture('semester-ahead')), 'CSEN 701'), REASONS.SEMESTER_AHEAD)
})

test('records: passed below the semester, overrides replace, notTaken omits', () => {
  const student = { _id: id() }
  const docs = recordDocs(fixture('prereq-met'), { student, courses })
  const c601 = docs.filter((d) => d.course.equals(courses['CSEN 601']._id))
  assert.deepEqual(
    c601.map((d) => d.status),
    [COURSE_RECORD_STATUS.FAILED, COURSE_RECORD_STATUS.PASSED],
  )
  const none = recordDocs(fixture('season-and-draft-offering'), { student, courses })
  assert.equal(
    none.some((d) => d.course.equals(courses['CSEN 602']._id)),
    false,
  )
  assert.equal(recordDocs(fixture('undeclared'), { student, courses }).length, 0)
})
