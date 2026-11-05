import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  BACHELOR_ELIGIBILITY,
  describeAllowance,
  eligibilityBadge,
  eligibilityCourseLists,
  groupCoursesBySemester,
  probationBadge,
  summarizeEligibility,
} from '../../client/src/pages/student-workspace/advising-details-format.js'
import {
  BACHELOR_ELIGIBILITY as SERVER_ELIGIBILITY,
  getAllowance,
} from './advising-details.service.js'

const eligibility = (overrides = {}) => ({
  status: BACHELOR_ELIGIBILITY.NOT_ELIGIBLE,
  reasons: [],
  failedCount: 0,
  maxFailedCourses: 2,
  failedCourses: [],
  englishNotPassed: [],
  incompleteCourses: [],
  ...overrides,
})
const course = (code, semester = 3, name = `${code} name`) => ({ code, name, semester })
const courses = (count) =>
  Array.from({ length: count }, (_, index) => course(`CSEN ${index + 100}`))

test('the client eligibility values match the server', () => {
  assert.deepEqual({ ...BACHELOR_ELIGIBILITY }, { ...SERVER_ELIGIBILITY })
})

test('not eligible: the summary counts incomplete courses and names English courses', () => {
  assert.equal(
    summarizeEligibility(
      eligibility({ incompleteCourses: courses(14), englishNotPassed: [course('RPW 401')] }),
    ),
    'Not eligible: 14 semester 1–6 courses not completed, RPW 401 not passed',
  )
})

test('not eligible: one incomplete course reads as singular', () => {
  assert.equal(
    summarizeEligibility(eligibility({ incompleteCourses: courses(1) })),
    'Not eligible: 1 semester 1–6 course not completed',
  )
})

test('not eligible: several English courses are all named', () => {
  assert.equal(
    summarizeEligibility(
      eligibility({ englishNotPassed: [course('AS 102', 1), course('RPW 401')] }),
    ),
    'Not eligible: AS 102, RPW 401 not passed',
  )
})

test('not eligible: too many failures are stated with the limit from the API', () => {
  assert.equal(
    summarizeEligibility(eligibility({ failedCount: 3, failedCourses: courses(3) })),
    'Not eligible: 3 unresolved failed courses (at most 2 allowed)',
  )
})

test('not eligible: failures within the limit are not named as the cause', () => {
  assert.equal(
    summarizeEligibility(
      eligibility({
        failedCount: 2,
        failedCourses: courses(2),
        englishNotPassed: [course('RPW 401')],
      }),
    ),
    'Not eligible: RPW 401 not passed',
  )
})

test('eligible: with and without allowed failures, singular and plural', () => {
  const status = BACHELOR_ELIGIBILITY.ELIGIBLE
  assert.equal(summarizeEligibility(eligibility({ status })), 'Eligible')
  assert.equal(
    summarizeEligibility(eligibility({ status, failedCount: 1 })),
    'Eligible: 1 unresolved failed course (allowed)',
  )
  assert.equal(
    summarizeEligibility(eligibility({ status, failedCount: 2 })),
    'Eligible: 2 unresolved failed courses (allowed)',
  )
})

test('undeclared major: cannot be determined', () => {
  assert.equal(
    summarizeEligibility(
      eligibility({ status: BACHELOR_ELIGIBILITY.CANNOT_BE_DETERMINED, failedCount: null }),
    ),
    'Cannot be determined: no declared CSEN or DMET major',
  )
})

test('missing or unknown eligibility never throws', () => {
  assert.equal(summarizeEligibility(undefined), '—')
  assert.equal(summarizeEligibility(null), '—')
  assert.equal(summarizeEligibility({ status: 'somethingNew' }), 'somethingNew')
  assert.equal(summarizeEligibility({}), '—')
  assert.deepEqual(eligibilityBadge('somethingNew'), { label: 'somethingNew', tone: 'neutral' })
  assert.deepEqual(eligibilityBadge(undefined), { label: '—', tone: 'neutral' })
  assert.deepEqual(eligibilityCourseLists(undefined), [])
})

test('the expandable lists leave out empty ones, and are empty when nothing is listed', () => {
  assert.deepEqual(eligibilityCourseLists(eligibility()), [])
  const lists = eligibilityCourseLists(
    eligibility({ englishNotPassed: [course('RPW 401')], failedCourses: [course('CSEN 102', 1)] }),
  )
  assert.deepEqual(
    lists.map(({ title }) => title),
    ['English not passed', 'Unresolved failed courses'],
  )
})

test('each list is grouped by semester, then sorted by code inside each group', () => {
  const [list] = eligibilityCourseLists(
    eligibility({
      incompleteCourses: [
        course('CSEN 601', 6),
        course('MATH 301', 3),
        course('CSEN 102', 1),
        course('CSEN 301', 3),
      ],
    }),
  )
  assert.deepEqual(
    list.groups.map(({ label, courses: grouped }) => [label, grouped.map(({ code }) => code)]),
    [
      ['Semester 1', ['CSEN 102']],
      ['Semester 3', ['CSEN 301', 'MATH 301']],
      ['Semester 6', ['CSEN 601']],
    ],
  )
})

test('semesters sort as numbers, and groups keep each course name', () => {
  const groups = groupCoursesBySemester([course('A 1', 10, 'Later'), course('B 1', 2, 'Earlier')])
  assert.deepEqual(
    groups.map(({ semester }) => semester),
    [2, 10],
  )
  assert.equal(groups[0].courses[0].name, 'Earlier')
})

test('a course with no semester goes last, under its own heading', () => {
  const groups = groupCoursesBySemester([
    { code: 'RPW 401', name: null, semester: null },
    course('AS 102', 1),
  ])
  assert.deepEqual(
    groups.map(({ label }) => label),
    ['Semester 1', 'No semester listed'],
  )
})

test('grouping does not reorder the summary: English stays in API order', () => {
  const data = eligibility({ englishNotPassed: [course('CPS 402', 4), course('RPW 401', 3)] })
  assert.equal(summarizeEligibility(data), 'Not eligible: CPS 402, RPW 401 not passed')
  const [list] = eligibilityCourseLists(data)
  assert.deepEqual(
    list.groups.map(({ semester }) => semester),
    [3, 4],
  )
})

test('grouping handles missing input', () => {
  assert.deepEqual(groupCoursesBySemester(undefined), [])
  assert.deepEqual(groupCoursesBySemester([]), [])
})

test('allowance wording, using the real service results', () => {
  assert.deepEqual(describeAllowance(getAllowance(5, 3.7)), {
    value: '23 credit hours',
    detail: 'Reduced from 30 for probation. No increase allowed.',
  })
  assert.deepEqual(describeAllowance(getAllowance(5, 2.0)), {
    value: '30 credit hours',
    detail: 'Standard allowance',
  })
  assert.deepEqual(describeAllowance(getAllowance(5, null)), {
    value: '30 credit hours',
    detail: 'May be reduced if the student is on probation',
  })
  assert.deepEqual(describeAllowance(getAllowance(1, 4.0)), {
    value: 'Not defined for this semester',
    detail: null,
  })
})

test('a missing allowance never throws', () => {
  assert.deepEqual(describeAllowance(undefined), { value: '—', detail: null })
})

test('probation badge covers yes, no and unknown', () => {
  assert.equal(probationBadge(true).label, 'On probation')
  assert.equal(probationBadge(false).label, 'Not on probation')
  assert.equal(probationBadge(null).label, 'Unknown')
  assert.equal(probationBadge(undefined).label, 'Unknown')
})
