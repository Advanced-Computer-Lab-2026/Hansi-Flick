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
  parseMidtermGrades,
  parsePlanBody,
  planChanges,
  progressGrade,
  statusBlockReason,
  actorBlockReason,
  advisorToNotify,
  creatorBlockReason,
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
  assert.ok(actorBlockReason('view', other, doc, student))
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
})

test('body checks: target below the probation line, whole hours, no duplicate courses', () => {
  const body = { targetGpa: 3.6, maxCreditHours: 20, courses: planCourses() }
  assert.equal(parsePlanBody(body).courses.length, 3)
  assertStatus(() => parsePlanBody({ ...body, targetGpa: 3.7 }), 400)
  assertStatus(() => parsePlanBody({ ...body, maxCreditHours: 2.5 }), 400)
  assertStatus(() => parsePlanBody({ ...body, courses: [body.courses[0], body.courses[0]] }), 400)
  assert.deepEqual(parsePlanBody({ note: ' x ' }, { partial: true }), { note: 'x' })
})

test('mid-term grades: only plan courses, null clears', () => {
  const grades = parseMidtermGrades(
    {
      grades: [
        { course: ID.db2, grade: 'F' },
        { course: ID.lab, grade: null },
      ],
    },
    planCourses(),
  )
  assert.equal(grades.get(ID.db2), 5.0)
  assert.equal(grades.get(ID.lab), null)
  assertStatus(
    () => parseMidtermGrades({ grades: [{ course: ID.other, grade: 1.0 }] }, planCourses()),
    400,
  )
})
