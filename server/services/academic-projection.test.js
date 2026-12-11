import assert from 'node:assert/strict'
import { test } from 'node:test'
import { COURSE_RECORD_STATUS as STATUS, MAJORS, ROLES } from '../constants/index.js'
import {
  PROBATION_VIEW,
  accessBlockReason,
  applyChangesToRecords,
  buildWhatIfOptions,
  parseChanges,
  projectFromData,
  projectGpa,
  seasonOfSemester,
  taughtInSeason,
} from './academic-projection.service.js'
import { BACHELOR_ELIGIBILITY } from './advising-details.service.js'

// Hex IDs so parseChanges accepts them.
const id = (n) => n.toString(16).padStart(24, '0')
const course = (n, code, semester, creditHours = 6) => ({
  _id: id(n),
  code,
  creditHours,
  curriculum: semester ? [{ major: MAJORS.CSEN, semester }] : [],
})
const english = ['AS 102', 'SM 101', 'RPW 401', 'CPS 402'].map((code, i) =>
  course(100 + i, code, 1 + i, 2),
)
const A = course(1, 'CSEN 501', 5)
const B = course(2, 'CSEN 605', 5)
const C = course(3, 'CSEN 603', 6)
const D = course(4, 'CSEN 701', 7, 5)
const E = course(5, 'CSEN 703', 7, 4)
const courses = [...english, A, B, C, D, E]
const rec = (c, status, grade = null) => ({ course: c._id, status, grade })
const passed = (c) => rec(c, STATUS.PASSED, 2.0)
const failed = (c) => rec(c, STATUS.FAILED, 5.0)
const current = (c) => rec(c, STATUS.CURRENT)

// Semester 7 → judged for semester 8 (allowance 24, 18 on probation).
const student = (gpa, completedHours = 100) => ({
  major: MAJORS.CSEN,
  currentSemester: 7,
  gpa,
  completedHours,
})
const changes = (body) => parseChanges(body)
const run = (s, body, records) => projectFromData(s, changes(body), { records, courses })
const baseRecords = [
  ...english.map(passed),
  failed(A),
  failed(B),
  failed(C),
  current(D),
  current(E),
]

test('normal grades: weighted by credit hours and added to completed hours', () => {
  const { gpa, completedHours } = projectGpa(
    student(2.0),
    changes({
      grades: [
        { course: D._id, grade: 1.0 },
        { course: E._id, grade: 'B' },
      ],
    }),
    { records: baseRecords, courseById: new Map(courses.map((c) => [c._id, c])) },
  )
  // (2.0*100 + 1.0*5 + 2.0*4) / 109
  assert.equal(completedHours, 109)
  assert.equal(gpa, Number(((200 + 5 + 8) / 109).toFixed(2)))
})

test('retake replaces the failed grade: points swap, hours unchanged', () => {
  const { gpa, completedHours } = projectGpa(
    student(3.0),
    changes({ retakes: [{ course: A._id, grade: 1.0 }] }),
    { records: baseRecords, courseById: new Map(courses.map((c) => [c._id, c])) },
  )
  // (3.0*100 - 5.0*6 + 1.0*6) / 100
  assert.equal(completedHours, 100)
  assert.equal(gpa, 2.76)
})

test('records copy: retake replaces the failed attempt, drop removes, F fails', () => {
  const copy = applyChangesToRecords(
    [failed(A), current(A), current(D), current(E)],
    changes({
      retakes: [{ course: A._id, grade: 2.0 }],
      drop: [E._id],
      grades: [{ course: D._id, grade: 5.0 }],
    }),
  )
  assert.deepEqual(
    copy.map((r) => [r.course, r.status]),
    [
      [A._id, STATUS.PASSED],
      [D._id, STATUS.FAILED],
    ],
  )
})

test('probation: crossing 3.70 upwards cuts the next-semester allowance', () => {
  const result = run(
    student(3.6),
    {
      grades: [
        { course: D._id, grade: 5.0 },
        { course: E._id, grade: 5.0 },
      ],
    },
    baseRecords,
  )
  assert.equal(result.semester, 8)
  assert.equal(result.current.probation.status, PROBATION_VIEW.OFF)
  assert.equal(result.current.nextTermAllowance.allowance, 24)
  assert.ok(result.projected.gpa >= 3.7)
  assert.equal(result.projected.probation.status, PROBATION_VIEW.ON)
  assert.equal(result.projected.nextTermAllowance.allowance, 18)
})

test('probation: a retake brings the GPA back under 3.70', () => {
  const result = run(student(3.75), { retakes: [{ course: A._id, grade: 1.0 }] }, baseRecords)
  assert.equal(result.current.probation.status, PROBATION_VIEW.ON)
  assert.equal(result.projected.probation.status, PROBATION_VIEW.OFF)
  assert.equal(result.projected.nextTermAllowance.reduced, false)
})

test('probation and allowance before semester 3: not applicable and not defined', () => {
  const result = run({ ...student(4.5), currentSemester: 1 }, {}, baseRecords)
  assert.equal(result.projected.probation.status, PROBATION_VIEW.NOT_APPLICABLE)
  assert.equal(result.projected.nextTermAllowance.allowance, null)
  assert.equal(result.projected.nextTermAllowance.note, 'Not defined for this semester')
})

test('bachelor eligibility flips when a retake leaves two failures', () => {
  const result = run(student(3.0), { retakes: [{ course: A._id, grade: 2.0 }] }, baseRecords)
  assert.equal(result.current.bachelorEligible.status, BACHELOR_ELIGIBILITY.NOT_ELIGIBLE)
  assert.equal(result.projected.bachelorEligible.status, BACHELOR_ELIGIBILITY.ELIGIBLE)
})

test('undeclared major: eligibility passes through as cannot be determined', () => {
  const result = run({ ...student(3.0), major: undefined }, {}, baseRecords)
  assert.equal(result.projected.bachelorEligible.status, BACHELOR_ELIGIBILITY.CANNOT_BE_DETERMINED)
})

test('400s: grade off the scale, grade on a failed course, retake of a passed course', () => {
  assert.throws(() => changes({ grades: [{ course: D._id, grade: 4.5 }] }), { statusCode: 400 })
  assert.throws(() => changes({ grades: [{ course: D._id, grade: 0.5 }] }), { statusCode: 400 })
  assert.throws(() => run(student(3), { grades: [{ course: A._id, grade: 2.0 }] }, baseRecords), {
    statusCode: 400,
  })
  assert.throws(
    () => run(student(3), { retakes: [{ course: english[0]._id, grade: 2.0 }] }, baseRecords),
    {
      statusCode: 400,
    },
  )
})

test('access: self, assigned advisor and coordinator only', () => {
  const s = { _id: id(900), assignedAdvisor: id(901) }
  assert.equal(accessBlockReason({ _id: id(900), role: ROLES.ADVISING_STUDENT }, s), null)
  assert.equal(accessBlockReason({ _id: id(901), role: ROLES.ADVISOR }, s), null)
  assert.equal(accessBlockReason({ _id: id(902), role: ROLES.COORDINATOR }, s), null)
  assert.ok(accessBlockReason({ _id: id(903), role: ROLES.ADVISOR }, s))
  assert.ok(accessBlockReason({ _id: id(904), role: ROLES.NORMAL_STUDENT }, s))
})

test('options: current, retakes (unresolved failures) and addable courses', () => {
  const extra = course(6, 'CSEN 801', 8, 4)
  const far = course(7, 'CSEN 901', 9, 4)
  const options = buildWhatIfOptions(student(3), {
    records: [...baseRecords, passed(B)],
    courses: [...courses, extra, far],
  })
  assert.deepEqual(
    options.current.map((c) => c.code),
    ['CSEN 701', 'CSEN 703'],
  )
  assert.deepEqual(
    options.retakes.map((c) => c.code),
    ['CSEN 501', 'CSEN 603'],
  )
  assert.deepEqual(
    options.addable.map((c) => c.code),
    ['CSEN 801'],
  )
})

test('400: a course repeated in one list or across lists (only add + grade may overlap)', () => {
  const tripleGrade = {
    add: [id(201)],
    grades: [1, 2, 3].map(() => ({ course: id(201), grade: 0.7 })),
  }
  const extra = course(201, 'CSEN 999', 8, 4)
  const withExtra = { records: baseRecords, courses: [...courses, extra] }
  assert.throws(() => projectFromData(student(3.0), changes(tripleGrade), withExtra), {
    statusCode: 400,
  })
  assert.throws(() => run(student(3.0), { add: [id(201), id(201)] }, baseRecords), {
    statusCode: 400,
  })
  assert.throws(
    () => run(student(3.0), { grades: [{ course: D._id, grade: 1 }], drop: [D._id] }, baseRecords),
    { statusCode: 400 },
  )
  const ok = projectFromData(
    student(3.0),
    changes({ add: [id(201)], grades: [{ course: id(201), grade: 0.7 }] }),
    withExtra,
  )
  assert.equal(ok.projected.completedHours, 104)
})

test('stored GPA with 0 completed hours is weighted by the graded records, never off the scale', () => {
  // 4 English courses (8h) passed + 3 failed (18h) = 26 graded hours behind GPA 2.0.
  const s = student(2.0, 0)
  const withF = run(s, { grades: [{ course: D._id, grade: 5.0 }] }, baseRecords)
  assert.equal(withF.projected.gpa, Number(((2.0 * 26 + 5 * 5) / 31).toFixed(2)))
  // No graded records at all: the retake counts as a new grade, not a negative swap.
  const empty = run(
    s,
    { retakes: [{ course: A._id, grade: 0.7 }] },
    [failed(A)].map((r) => ({ ...r, status: STATUS.FAILED })),
  )
  assert.ok(empty.projected.gpa >= 0.7 && empty.projected.gpa <= 5.0)
})

test('seasonOfSemester: odd semesters are taught in winter, even ones in spring', () => {
  assert.equal(seasonOfSemester(7), 'winter')
  assert.equal(seasonOfSemester(6), 'spring')
  assert.equal(seasonOfSemester(null), null)
})

test('taughtInSeason: by the semester in the student major, open for summer and electives', () => {
  const csen6 = { curriculum: [{ major: 'CSEN', semester: 6 }] }
  assert.equal(taughtInSeason(csen6, 'CSEN', 'spring'), true)
  assert.equal(taughtInSeason(csen6, 'CSEN', 'winter'), false)
  assert.equal(taughtInSeason(csen6, 'CSEN', 'summer'), true)
  assert.equal(taughtInSeason({ curriculum: [] }, 'CSEN', 'winter'), true)
})
