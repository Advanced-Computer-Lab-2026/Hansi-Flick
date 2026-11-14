import assert from 'node:assert/strict'
import { test } from 'node:test'
import { COURSE_RECORD_STATUS as STATUS, RECORD_SEASONS as S, ROLES } from '../constants/index.js'
import {
  MESSAGES,
  hoursProblem,
  makeupProblem,
  pairProblem,
  parseRemovalBody,
  submitBlockReason,
} from './mandatory-removal.service.js'

const attempt = (season, status = STATUS.FAILED, academicYear = '2025/2026') => ({
  season,
  status,
  academicYear,
})
const makeup = (attempts, failedCount) => makeupProblem({ code: 'CSEN 701', attempts, failedCount })

test('first makeup: always available after a regular-season failure', () => {
  assert.equal(makeup([attempt(S.SPRING)], 1), null)
  assert.equal(makeup([attempt(S.WINTER)], 5), null)
})

test('second makeup: only with one or two failed courses', () => {
  const afterFirst = [attempt(S.SPRING), attempt(S.FIRST_MAKEUP)]
  assert.equal(makeup(afterFirst, 1), null)
  assert.equal(makeup(afterFirst, 2), null)
  assert.equal(makeup(afterFirst, 3), MESSAGES.SECOND_MAKEUP_FAILED_COUNT('CSEN 701', 3))
})

test('makeup: none left after a second makeup; unattended is not eligible', () => {
  const both = [attempt(S.SPRING), attempt(S.FIRST_MAKEUP), attempt(S.SECOND_MAKEUP)]
  assert.equal(makeup(both, 1), MESSAGES.MAKEUP_NONE_LEFT('CSEN 701'))
  assert.equal(makeup([attempt(S.SPRING, STATUS.UNATTENDED)], 1), MESSAGES.MAKEUP_UNATTENDED('CSEN 701'))
})

test('makeup: a newer academic year starts a new round', () => {
  const retake = [
    attempt(S.SPRING, STATUS.FAILED, '2024/2025'),
    attempt(S.SECOND_MAKEUP, STATUS.FAILED, '2024/2025'),
    attempt(S.WINTER, STATUS.FAILED, '2025/2026'),
  ]
  assert.equal(makeup(retake, 4), null)
})

test('deferral: more than 157 completed hours (157 rejected, 158 accepted)', () => {
  assert.equal(hoursProblem(157), MESSAGES.HOURS_NOT_ENOUGH(157))
  assert.equal(hoursProblem(158), null)
  assert.equal(hoursProblem(undefined), MESSAGES.HOURS_NOT_ENOUGH(0))
})

test('restricted pair: the partner must be taken the same term, in either order', () => {
  assert.equal(pairProblem({ code: 'MATH 203', takenCodes: ['MATH 103'] }), null)
  assert.equal(pairProblem({ code: 'MATH 103', takenCodes: ['MATH 203'] }), null)
  assert.equal(
    pairProblem({ code: 'MATH 103', takenCodes: ['PHYS 101'] }),
    MESSAGES.NO_RESTRICTED_PAIR('MATH 103'),
  )
  assert.equal(
    pairProblem({ code: 'CSEN 701', takenCodes: ['MATH 103', 'MATH 203'] }),
    MESSAGES.NO_RESTRICTED_PAIR('CSEN 701'),
  )
})

test('body: course, reason and a non-empty explanation are required', () => {
  const course = '0123456789abcdef01234567'
  assert.deepEqual(parseRemovalBody({ course, reason: 'makeupEligibility', explanation: ' x ' }), {
    courseId: course,
    reason: 'makeupEligibility',
    explanation: 'x',
    termId: undefined,
  })
  for (const body of [
    null,
    [],
    { course: 'bad', reason: 'makeupEligibility', explanation: 'x' },
    { course, reason: 'other', explanation: 'x' },
    { course, reason: 'makeupEligibility', explanation: '   ' },
    { course, reason: 'makeupEligibility', explanation: 'x'.repeat(1001) },
  ]) {
    assert.throws(() => parseRemovalBody(body), { statusCode: 400 })
  }
})

test('access: only the assigned Advisor submits', () => {
  const advisor = { _id: 'a1', role: ROLES.ADVISOR }
  assert.equal(submitBlockReason(advisor, { assignedAdvisor: 'a1' }), null)
  assert.equal(submitBlockReason(advisor, { assignedAdvisor: 'a2' }), MESSAGES.NOT_ASSIGNED_ADVISOR)
  assert.equal(submitBlockReason(advisor, {}), MESSAGES.NO_ASSIGNED_ADVISOR)
  assert.equal(
    submitBlockReason({ _id: 'c', role: ROLES.COORDINATOR }, { assignedAdvisor: 'c' }),
    MESSAGES.ROLE_NOT_ALLOWED,
  )
})
