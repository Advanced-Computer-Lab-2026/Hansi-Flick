import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  COURSE_RECORD_STATUS as STATUS,
  MAJORS,
  RECOVERY_PLAN_PROGRESS as PROGRESS,
  RECOVERY_PLAN_STATUS as PLAN,
  ROLES,
} from '../constants/index.js'
import {
  checkPlanRules,
  computeProgress,
  isOffTrackTransition,
  isOnProbation,
  countDashboard,
  dashboardRow,
  filterDashboard,
  parseDashboardQuery,
  parseMidtermGrades,
  parsePercentage,
  percentageToGrade,
  parsePlanBody,
  planChanges,
  progressGrade,
  statusBlockReason,
  actorBlockReason,
  planPermissions,
  advisorToNotify,
  creatorBlockReason,
  projectableCourses,
} from './recovery-plan.service.js'

// Same numbers as the MS3 Recovery seed fixture (95-95001): semester 6, GPA 3.90 over
// 80 hours, CSEN 501 failed (6h), CSEN 604 and DMET 602 in progress (4h each).
const ID = {
  db1: 'aaaaaaaaaaaaaaaaaaaaaaa1',
  db2: 'aaaaaaaaaaaaaaaaaaaaaaa2',
  lab: 'aaaaaaaaaaaaaaaaaaaaaaa3',
  advisor: 'bbbbbbbbbbbbbbbbbbbbbbb1',
  other: 'bbbbbbbbbbbbbbbbbbbbbbb2',
  student: 'ccccccccccccccccccccccc1',
}
const csen = (semester) => [{ major: MAJORS.CSEN, semester }]
const data = {
  courses: [
    { _id: ID.db1, code: 'CSEN 501', creditHours: 6, curriculum: csen(5) },
    { _id: ID.db2, code: 'CSEN 604', creditHours: 4, curriculum: csen(6) },
    { _id: ID.lab, code: 'DMET 602', creditHours: 4, curriculum: csen(6) },
  ],
  records: [
    { course: ID.db1, status: STATUS.FAILED, grade: 5.0 },
    { course: ID.db2, status: STATUS.CURRENT, grade: null },
    { course: ID.lab, status: STATUS.CURRENT, grade: null },
  ],
}
const student = {
  _id: ID.student,
  major: MAJORS.CSEN,
  currentSemester: 6,
  gpa: 3.9,
  completedHours: 80,
  assignedAdvisor: ID.advisor,
}
const planCourses = (overrides = {}) => [
  { course: ID.db1, isRetake: true, targetGrade: 2.0, ...overrides[ID.db1] },
  { course: ID.db2, isRetake: false, targetGrade: 2.0, ...overrides[ID.db2] },
  { course: ID.lab, isRetake: false, targetGrade: 2.0, ...overrides[ID.lab] },
]
const plan = (extra = {}) => ({
  targetGpa: 3.6,
  maxCreditHours: 20,
  courses: planCourses(),
  ...extra,
})
const assertStatus = (fn, status) => assert.throws(fn, (error) => error.statusCode === status)

test('progress: notStarted until the first mid-term grade, then onTrack when projected ≤ target', () => {
  const courses = planCourses()
  assert.equal(
    computeProgress({ courses, projectedGpa: 3.0, targetGpa: 3.6 }),
    PROGRESS.NOT_STARTED,
  )
  courses[1].midtermGrade = 1.0
  assert.equal(computeProgress({ courses, projectedGpa: 3.6, targetGpa: 3.6 }), PROGRESS.ON_TRACK)
  assert.equal(computeProgress({ courses, projectedGpa: 3.61, targetGpa: 3.6 }), PROGRESS.OFF_TRACK)
})

test('off-track notification only when progress changes to offTrack', () => {
  assert.equal(isOffTrackTransition(PROGRESS.NOT_STARTED, PROGRESS.OFF_TRACK), true)
  assert.equal(isOffTrackTransition(PROGRESS.ON_TRACK, PROGRESS.OFF_TRACK), true)
  assert.equal(isOffTrackTransition(PROGRESS.OFF_TRACK, PROGRESS.OFF_TRACK), false)
  assert.equal(isOffTrackTransition(PROGRESS.OFF_TRACK, PROGRESS.ON_TRACK), false)
  assert.equal(isOffTrackTransition(PROGRESS.NOT_STARTED, PROGRESS.ON_TRACK), false)
})

test('status rules per action', () => {
  assert.equal(statusBlockReason('edit', PLAN.DRAFT), null)
  assert.ok(statusBlockReason('edit', PLAN.ACTIVE))
  assert.equal(statusBlockReason('accept', PLAN.DRAFT), null)
  assert.ok(statusBlockReason('accept', PLAN.ACTIVE))
  assert.equal(statusBlockReason('midterm', PLAN.ACTIVE), null)
  assert.ok(statusBlockReason('midterm', PLAN.DRAFT))
  assert.equal(statusBlockReason('cancel', PLAN.DRAFT), null)
  assert.equal(statusBlockReason('cancel', PLAN.ACTIVE), null)
  assert.ok(statusBlockReason('cancel', PLAN.COMPLETED))
  assert.equal(statusBlockReason('complete', PLAN.ACTIVE), null)
  assert.ok(statusBlockReason('complete', PLAN.DRAFT))
  assert.ok(statusBlockReason('complete', PLAN.CANCELLED))
})

test('who may act: assigned Advisor creates, current assigned Advisor changes, only the student accepts', () => {
  const doc = { student: ID.student, advisor: ID.advisor }
  const advisor = { _id: ID.advisor, role: ROLES.ADVISOR }
  const other = { _id: ID.other, role: ROLES.ADVISOR }
  const self = { _id: ID.student, role: ROLES.ADVISING_STUDENT }
  const coordinator = { _id: ID.other, role: ROLES.COORDINATOR }
  assert.equal(creatorBlockReason(advisor, student), null)
  assert.ok(creatorBlockReason(other, student))
  assert.equal(actorBlockReason('accept', self, doc, student), null)
  assert.ok(actorBlockReason('accept', advisor, doc, student))
  assert.equal(actorBlockReason('midterm', advisor, doc, student), null)
  assert.ok(actorBlockReason('midterm', other, doc, student))
  assert.ok(actorBlockReason('cancel', self, doc, student))
  assert.ok(actorBlockReason('edit', coordinator, doc, student))
  assert.equal(actorBlockReason('view', coordinator, doc, student), null)
  // Any Advisor reads (R6); a student only their own plan.
  assert.equal(actorBlockReason('view', other, doc, student), null)
  assert.ok(actorBlockReason('view', { _id: ID.other, role: ROLES.ADVISING_STUDENT }, doc, student))
})

test('reassigned student: the new Advisor takes over the plan, the creator only views', () => {
  const doc = { student: ID.student, advisor: ID.advisor }
  const reassigned = { ...student, assignedAdvisor: ID.other }
  const creator = { _id: ID.advisor, role: ROLES.ADVISOR }
  const newAdvisor = { _id: ID.other, role: ROLES.ADVISOR }
  for (const action of ['edit', 'midterm', 'cancel', 'complete']) {
    assert.equal(actorBlockReason(action, newAdvisor, doc, reassigned), null, action)
    assert.ok(actorBlockReason(action, creator, doc, reassigned), action)
  }
  assert.equal(actorBlockReason('view', newAdvisor, doc, reassigned), null)
  assert.equal(actorBlockReason('view', creator, doc, reassigned), null)
  assert.equal(advisorToNotify(doc, reassigned), ID.other)
  assert.equal(advisorToNotify(doc, { ...student, assignedAdvisor: null }), ID.advisor)
})

test('probation comes from getProbation for the current semester', () => {
  assert.equal(isOnProbation(student), true)
  assert.equal(isOnProbation({ ...student, gpa: 2.5 }), false)
  assert.equal(isOnProbation({ ...student, currentSemester: 2 }), false)
})

test('plan courses become retakes, current grades or added courses', () => {
  const changes = planChanges(
    [...planCourses(), { course: 'aaaaaaaaaaaaaaaaaaaaaaa9', isRetake: false, targetGrade: 1.0 }],
    data.records,
    progressGrade,
  )
  assert.deepEqual(changes.retakes, [{ course: ID.db1, grade: 2.0 }])
  assert.deepEqual(changes.add, ['aaaaaaaaaaaaaaaaaaaaaaa9'])
  assert.equal(changes.grades.length, 3)
})

test('plan rules: reachable target, allowance, hours, retake only for a failed course', () => {
  // Best case: (312 − 25.8 + 5.6) / 88 = 3.32; target grades B: 310 / 88 = 3.52.
  assert.equal(checkPlanRules(student, plan(), data), 3.52)
  assertStatus(() => checkPlanRules(student, plan({ targetGpa: 3.3 }), data), 400)
  // Probation allowance for semester 6 is 23.
  assert.equal(checkPlanRules(student, plan({ maxCreditHours: 23 }), data), 3.52)
  assertStatus(() => checkPlanRules(student, plan({ maxCreditHours: 24 }), data), 400)
  assertStatus(() => checkPlanRules(student, plan({ maxCreditHours: 13 }), data), 400)
  const badRetake = plan({ courses: planCourses({ [ID.db2]: { isRetake: true } }) })
  assertStatus(() => checkPlanRules(student, badRetake, data), 400)
  const missingRetake = plan({ courses: planCourses({ [ID.db1]: { isRetake: false } }) })
  assertStatus(() => checkPlanRules(student, missingRetake, data), 400)
  // Each rule error names its form field, so the UI shows it next to that field.
  const fieldOf = (fn) => {
    try {
      fn()
    } catch (error) {
      return error.errors?.[0]?.field
    }
  }
  assert.equal(
    fieldOf(() => checkPlanRules(student, plan({ targetGpa: 3.3 }), data)),
    'targetGpa',
  )
  assert.equal(
    fieldOf(() => checkPlanRules(student, plan({ maxCreditHours: 24 }), data)),
    'maxCreditHours',
  )
  assert.equal(
    fieldOf(() => checkPlanRules(student, missingRetake, data)),
    'courses',
  )
})

test('body checks: target below the probation line, whole hours, no duplicate courses', () => {
  const body = { targetGpa: 3.6, maxCreditHours: 20, courses: planCourses() }
  assert.equal(parsePlanBody(body).courses.length, 3)
  assertStatus(() => parsePlanBody({ ...body, targetGpa: 3.7 }), 400)
  assertStatus(() => parsePlanBody({ ...body, maxCreditHours: 2.5 }), 400)
  assertStatus(() => parsePlanBody({ ...body, courses: [body.courses[0], body.courses[0]] }), 400)
  assert.deepEqual(parsePlanBody({ note: ' x ' }, { partial: true }), { note: 'x' })
})

test('mid-term marks: percentages only, converted per course, null clears', () => {
  const grades = parseMidtermGrades(
    {
      grades: [
        { course: ID.db2, percentage: 40 },
        { course: ID.lab, percentage: null },
      ],
    },
    planCourses(),
  )
  assert.deepEqual(grades.get(ID.db2), { percentage: 40, grade: 5.0 })
  assert.deepEqual(grades.get(ID.lab), { percentage: null, grade: null })
  assertStatus(
    () => parseMidtermGrades({ grades: [{ course: ID.other, percentage: 90 }] }, planCourses()),
    400,
  )
  assertStatus(
    () => parseMidtermGrades({ grades: [{ course: ID.db2, percentage: 'B' }] }, planCourses()),
    400,
  )
})

test('percentage → GUC grade boundaries (a boundary goes to the higher grade)', () => {
  const grade = (value) => percentageToGrade(parsePercentage(value))
  assert.equal(grade(100), 0.7)
  assert.equal(grade(94), 0.7)
  assert.equal(grade(93.9), 1.0)
  assert.equal(grade(78), 2.0)
  assert.equal(grade(77.9), 2.3)
  assert.equal(grade(50), 4.0)
  assert.equal(grade(49.9), 5.0)
  assert.equal(grade(0), 5.0)
  assertStatus(() => parsePercentage(-1), 400)
  assertStatus(() => parsePercentage(101), 400)
  assertStatus(() => parsePercentage(Number.NaN), 400)
})

test('UI flags and reasons: a draft waits for the student, a non-assigned Advisor reads only', () => {
  const draft = { student: ID.student, advisor: ID.advisor, status: PLAN.DRAFT }
  const advisor = { _id: ID.advisor, role: ROLES.ADVISOR }
  const self = { _id: ID.student, role: ROLES.ADVISING_STUDENT }
  const asAdvisor = planPermissions(advisor, draft, student)
  assert.equal(asAdvisor.canEdit, true)
  assert.equal(asAdvisor.canAccept, false)
  assert.equal(asAdvisor.canEnterGrades, false)
  assert.equal(asAdvisor.blockedReasons.midterm, 'Waiting for the student to accept')
  assert.equal(planPermissions(self, draft, student).canAccept, true)
  const other = planPermissions({ _id: ID.other, role: ROLES.ADVISOR }, draft, student)
  assert.equal(other.canEdit, false)
  assert.equal(other.blockedReasons.edit, 'Only the assigned Advisor can edit')
  const active = planPermissions(advisor, { ...draft, status: PLAN.ACTIVE }, student)
  assert.deepEqual(
    [active.canEdit, active.canEnterGrades, active.canCancel, active.canComplete],
    [false, true, true, true],
  )
})

// One probation student per dashboard case (same shapes as the MS3 Recovery seed).
const dashStudent = (studentId, fullName, advisorId = ID.advisor) => ({
  _id: `${studentId}-id`,
  studentId,
  fullName,
  gpa: 3.9,
  assignedAdvisor: { _id: advisorId, fullName: advisorId === ID.advisor ? 'Rania' : 'Omar' },
})
const dashRows = [
  dashboardRow(dashStudent('96-96001', 'No Plan'), null),
  dashboardRow(dashStudent('96-96002', 'Draft'), {
    status: PLAN.DRAFT,
    progress: PROGRESS.NOT_STARTED,
  }),
  dashboardRow(dashStudent('96-96003', 'On Track'), {
    status: PLAN.ACTIVE,
    progress: PROGRESS.ON_TRACK,
  }),
  dashboardRow(dashStudent('96-96004', 'Off Track', ID.other), {
    status: PLAN.ACTIVE,
    progress: PROGRESS.OFF_TRACK,
  }),
  dashboardRow(dashStudent('96-96005', 'Completed'), {
    status: PLAN.COMPLETED,
    progress: PROGRESS.ON_TRACK,
  }),
  dashboardRow(dashStudent('96-96006', 'Cancelled'), {
    status: PLAN.CANCELLED,
    progress: PROGRESS.NOT_STARTED,
  }),
]

test('dashboard counters: probation, no plan, waiting, on/off track (active plans only)', () => {
  assert.deepEqual(countDashboard(dashRows), {
    onProbation: 6,
    noPlan: 1,
    waitingForAcceptance: 1,
    onTrack: 1,
    offTrack: 1,
  })
  assert.equal(dashRows[0].planStatus, 'none')
  assert.equal(dashRows[0].progress, null)
})

test('dashboard filters: status, progress, advisor and search by ID or name', () => {
  const ids = (filters) => filterDashboard(dashRows, filters).map((row) => row.student.studentId)
  assert.deepEqual(ids({ status: 'none' }), ['96-96001'])
  assert.deepEqual(ids({ progress: PROGRESS.ON_TRACK }), ['96-96003', '96-96005'])
  assert.deepEqual(ids({ status: PLAN.ACTIVE, progress: PROGRESS.OFF_TRACK }), ['96-96004'])
  assert.deepEqual(ids({ advisor: ID.other }), ['96-96004'])
  assert.deepEqual(ids({ search: 'track' }), ['96-96003', '96-96004'])
  assert.deepEqual(ids({ search: '96-96006' }), ['96-96006'])
  assert.deepEqual(ids({ search: '(' }), [])
  assertStatus(() => parseDashboardQuery({ status: 'open' }), 400)
  assertStatus(() => parseDashboardQuery({ progress: 'late' }), 400)
  assertStatus(() => parseDashboardQuery({ advisor: 'not-an-id' }), 400)
  assertStatus(() => parseDashboardQuery({ search: 'x'.repeat(101) }), 400)
  assert.deepEqual(parseDashboardQuery({ status: 'none', search: '  96 ' }), {
    status: 'none',
    progress: undefined,
    advisor: undefined,
    search: '96',
  })
})

test('plan rules: the target grades themselves must reach the target GPA', () => {
  // Best case 3.32 is reachable, but the B targets give 3.52, worse than 3.4.
  let error
  try {
    checkPlanRules(student, plan({ targetGpa: 3.4 }), data)
  } catch (caught) {
    error = caught
  }
  assert.equal(error?.statusCode, 400)
  assert.equal(error.errors[0].field, 'courses')
  assert.match(error.message, /3\.52/)
})

test('mid-term projection skips plan courses that were finished or dropped since', () => {
  const finished = {
    ...data,
    records: [
      data.records[0],
      { course: ID.db2, status: STATUS.PASSED, grade: 2.0 },
      data.records[2],
    ],
  }
  const kept = projectableCourses(student, planCourses(), finished).map((entry) => entry.course)
  assert.deepEqual(kept, [ID.db1, ID.lab])
  assert.equal(projectableCourses(student, planCourses(), data).length, 3)
})
