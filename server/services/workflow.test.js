import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  ADVISING_WORKFLOW_STATUS as ADVISING,
  EXTRA_HOURS_DECISION,
  NORMAL_WORKFLOW_STATUS as NORMAL,
  REQUEST_DECISION,
  ROLES,
  SCHEDULE_STATUS,
  SETTLEMENT_STATUS,
  SLOT_CHANGE_STATUS,
  SWAP_REQUEST_STATUS,
} from '../constants/index.js'
import { ExtraHoursRequest, MandatoryRemovalRequest, SwapRequest, Term } from '../models/index.js'
import {
  PENDING_REQUEST_TYPES as PENDING,
  deriveWorkflowStatus,
  loadWorkflowActivity,
  pendingRequestTypes,
} from './workflow.service.js'

const normal = { _id: 'normal', role: ROLES.NORMAL_STUDENT }
const partner = { _id: 'partner', role: ROLES.NORMAL_STUDENT }
const advising = { _id: 'advising', role: ROLES.ADVISING_STUDENT }
const term = { _id: 'current', swapDeadline: new Date(10), advisingDeadline: new Date(20) }
const review = {
  status: SCHEDULE_STATUS.READY_FOR_STUDENT_REVIEW,
  term: term._id,
  readyForReviewAt: new Date(5),
}
const processed = { status: SCHEDULE_STATUS.PROCESSED, term: term._id }

function query(data) {
  return {
    select() {
      return this
    },
    sort() {
      return this
    },
    lean: async () => data,
  }
}

test('swap outcomes include both participants and expired open requests', async (t) => {
  const completion = {
    student: normal._id,
    decidedBy: partner._id,
    term: term._id,
    status: SWAP_REQUEST_STATUS.COMPLETED,
    createdAt: new Date(2),
    updatedAt: new Date(6),
    decidedAt: new Date(6),
  }
  const withdrawn = {
    student: partner._id,
    term: term._id,
    status: SWAP_REQUEST_STATUS.WITHDRAWN,
    createdAt: new Date(3),
    updatedAt: new Date(7),
  }
  const oldSwap = { ...completion, term: 'older', status: SWAP_REQUEST_STATUS.OPEN }
  const newerSwap = {
    ...completion,
    status: SWAP_REQUEST_STATUS.OPEN,
    createdAt: new Date(8),
    updatedAt: new Date(8),
  }
  const swaps = [withdrawn, completion, oldSwap]
  t.mock.method(SwapRequest, 'find', () => query(swaps))
  t.mock.method(Term, 'find', () => query([term]))
  const schedules = new Map([
    [normal._id, processed],
    [partner._id, processed],
  ])
  const load = (now) => loadWorkflowActivity([normal, partner], schedules, now)

  const activity = await load(9)
  for (const student of [normal, partner]) {
    assert.equal(
      deriveWorkflowStatus(student, processed, activity.get(student._id)).status,
      NORMAL.SWAP_COMPLETED,
    )
  }
  swaps.push(newerSwap)
  const open = (await load(9)).get(normal._id)
  assert.equal(deriveWorkflowStatus(normal, processed, open).status, NORMAL.SWAP_REQUEST_OPEN)
  const expired = (await load(11)).get(normal._id)
  assert.deepEqual(deriveWorkflowStatus(normal, processed, expired), {
    status: NORMAL.SWAP_EXPIRED,
    blockingStep: null,
    updatedAt: term.swapDeadline,
  })
  assert.equal(newerSwap.status, SWAP_REQUEST_STATUS.OPEN)
})

test('an approval can be pending before a schedule draft exists', async (t) => {
  t.mock.method(Term, 'findCurrent', async () => term)
  t.mock.method(Term, 'find', () => query([term]))
  t.mock.method(MandatoryRemovalRequest, 'find', () => query([]))
  t.mock.method(ExtraHoursRequest, 'find', () =>
    query([{ student: advising._id, term: term._id, decision: EXTRA_HOURS_DECISION.PENDING }]),
  )
  const activity = await loadWorkflowActivity([advising], new Map())
  assert.equal(
    deriveWorkflowStatus(advising, null, activity.get(advising._id)).status,
    ADVISING.PENDING_APPROVAL,
  )
})

test('advising workflow prioritizes unresolved decisions and tracks settlement and processing', () => {
  const request = {
    decision: EXTRA_HOURS_DECISION.APPROVED,
    settlementStatus: SETTLEMENT_STATUS.DEFERRED_TO_NEXT_INSTALLMENT,
    updatedAt: new Date(8),
  }
  const pendingChange = { status: SLOT_CHANGE_STATUS.PENDING, updatedAt: new Date(9) }
  const status = (schedule, activity, now = 10) =>
    deriveWorkflowStatus(advising, schedule, { term, ...activity }, now).status

  assert.equal(status(review), ADVISING.READY_FOR_STUDENT_REVIEW)
  assert.equal(status(review, {}, 21), ADVISING.READY_TO_PROCESS)
  assert.equal(
    status(review, { extraHours: [request], slotChanges: [pendingChange] }),
    ADVISING.CHANGE_REQUEST_PENDING,
  )
  assert.equal(status(review, { extraHours: [request] }), ADVISING.DEFERRED_TO_NEXT_INSTALLMENT)
  request.settlementStatus = SETTLEMENT_STATUS.FAILED
  assert.equal(status(review, { extraHours: [request] }), ADVISING.AWAITING_PAYMENT_CHOICE)
  request.settlementStatus = SETTLEMENT_STATUS.PAID
  assert.equal(status(review, { extraHours: [request] }), ADVISING.READY_TO_PROCESS)
  assert.equal(status(processed, { extraHours: [request] }), ADVISING.PROCESSED)
})

test('req 52: pending-request types list every kind still waiting', () => {
  assert.deepEqual(pendingRequestTypes(), [])
  assert.deepEqual(
    pendingRequestTypes({
      slotChanges: [{ status: SLOT_CHANGE_STATUS.PENDING }],
      removals: [{ status: REQUEST_DECISION.PENDING }],
      extraHours: [
        { decision: EXTRA_HOURS_DECISION.PENDING },
        {
          decision: EXTRA_HOURS_DECISION.APPROVED,
          settlementStatus: SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE,
        },
      ],
    }),
    [PENDING.SLOT_CHANGE, PENDING.EXTRA_HOURS, PENDING.MANDATORY_REMOVAL, PENDING.PAYMENT_CHOICE],
  )
  // Decided or settled requests are no longer waiting.
  assert.deepEqual(
    pendingRequestTypes({
      slotChanges: [{ status: SLOT_CHANGE_STATUS.APPROVED }],
      removals: [{ status: REQUEST_DECISION.REJECTED }],
      extraHours: [
        { decision: EXTRA_HOURS_DECISION.APPROVED, settlementStatus: SETTLEMENT_STATUS.PAID },
      ],
    }),
    [],
  )
})
