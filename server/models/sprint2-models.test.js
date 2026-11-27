import assert from 'node:assert/strict'
import { test } from 'node:test'
import mongoose from 'mongoose'
import {
  EXTRA_HOURS_DECISION,
  MANDATORY_REMOVAL_REASONS,
  PAYMENT_METHODS,
  PAYMENT_STATUS,
  ROLES,
  SCHEDULE_ACTIVITY_ACTIONS,
  SETTLEMENT_OPTIONS,
  SETTLEMENT_STATUS,
  SLOT_CHANGE_STATUS,
  SLOT_TYPES,
  SWAP_REQUEST_STATUS,
} from '../constants/index.js'
import {
  ExtraHoursRequest,
  MandatoryRemovalRequest,
  Payment,
  ScheduleActivity,
  SlotChangeRequest,
  SwapRequest,
} from './index.js'

const id = () => new mongoose.Types.ObjectId()
const errorsOf = async (doc) => {
  try {
    await doc.validate()
    return []
  } catch (error) {
    return Object.keys(error.errors)
  }
}

test('swap requests need distinct desired groups other than the current one', async () => {
  const base = { student: id(), term: id(), schedule: id(), currentGroup: 1 }
  assert.deepEqual(await errorsOf(new SwapRequest({ ...base, desiredGroups: [2, 3] })), [])
  assert.deepEqual(await errorsOf(new SwapRequest({ ...base, desiredGroups: [] })), [
    'desiredGroups',
  ])
  assert.deepEqual(await errorsOf(new SwapRequest({ ...base, desiredGroups: [1, 2] })), [
    'desiredGroups',
  ])
  assert.equal(new SwapRequest(base).status, SWAP_REQUEST_STATUS.OPEN)
})

test('an approved slot change names its replacement slot', async () => {
  const request = new SlotChangeRequest({
    student: id(),
    term: id(),
    schedule: id(),
    course: id(),
    offering: id(),
    slotType: SLOT_TYPES.TUTORIAL,
    currentSlot: id(),
  })
  assert.equal(request.status, SLOT_CHANGE_STATUS.PENDING)
  request.changeStatus(SLOT_CHANGE_STATUS.APPROVED, id(), 'Moved to tutorial 4')
  assert.deepEqual(await errorsOf(request), ['replacementSlot'])
  request.replacementSlot = id()
  assert.deepEqual(await errorsOf(request), [])
  assert.equal(request.history.at(-1).status, SLOT_CHANGE_STATUS.APPROVED)
  assert.equal(request.history.at(-1).note, 'Moved to tutorial 4')
})

test('extra-hours prices are saved per line and totals worked out', async () => {
  const request = new ExtraHoursRequest({
    reference: 'EH-0001',
    student: id(),
    term: id(),
    requestedBy: id(),
    items: [
      { course: id(), creditHours: 4, isRepeat: true },
      { course: id(), creditHours: 2 },
    ],
  })
  assert.deepEqual(await errorsOf(request), [])
  assert.deepEqual(
    request.items.map((item) => [item.pricePerHour, item.subtotal]),
    [
      [1000, 4000],
      [800, 1600],
    ],
  )
  assert.equal(request.totalHours, 6)
  assert.equal(request.totalAmount, 5600)
  // A saved price stays even if it differs from today's.
  request.items[1].pricePerHour = 750
  await request.validate()
  assert.equal(request.totalAmount, 5500)
})

test('only an approved extra-hours request has a settlement status', async () => {
  const request = new ExtraHoursRequest({
    reference: 'EH-0002',
    student: id(),
    term: id(),
    requestedBy: id(),
    items: [{ course: id(), creditHours: 4 }],
    settlementStatus: SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE,
  })
  assert.deepEqual(await errorsOf(request), ['settlementStatus'])
  request.changeStatus(EXTRA_HOURS_DECISION.APPROVED, id(), undefined, 'decision')
  assert.deepEqual(await errorsOf(request), [])
  assert.equal(request.history[0].status, EXTRA_HOURS_DECISION.APPROVED)
  assert.deepEqual(await errorsOf(new ExtraHoursRequest({ ...request.toObject(), items: [] })), [
    'items',
  ])
})

test('payments follow their settlement option', async () => {
  const base = { extraHoursRequest: id(), student: id(), amount: 4000 }
  const payNow = { ...base, settlementOption: SETTLEMENT_OPTIONS.PAY_NOW }
  const deferred = { ...base, settlementOption: SETTLEMENT_OPTIONS.NEXT_INSTALLMENT }
  assert.deepEqual(
    await errorsOf(
      new Payment({ ...payNow, method: PAYMENT_METHODS.WALLET, status: PAYMENT_STATUS.PENDING }),
    ),
    [],
  )
  assert.deepEqual(await errorsOf(new Payment({ ...payNow, status: PAYMENT_STATUS.PENDING })), [
    'method',
  ])
  assert.deepEqual(
    await errorsOf(
      new Payment({ ...payNow, method: PAYMENT_METHODS.GATEWAY, status: PAYMENT_STATUS.PAID }),
    ),
    ['transactionReference'],
  )
  assert.deepEqual(
    (await errorsOf(new Payment({ ...deferred, status: PAYMENT_STATUS.PAID }))).sort(),
    ['deferredReference', 'installmentTerm', 'status', 'transactionReference'],
  )
  assert.deepEqual(
    await errorsOf(
      new Payment({
        ...deferred,
        status: PAYMENT_STATUS.OUTSTANDING,
        deferredReference: 'DEF-0001',
        installmentTerm: id(),
      }),
    ),
    [],
  )
})

test('activity entries copy the staff member and need a reason to reopen', async () => {
  const entry = new ScheduleActivity({
    student: id(),
    schedule: id(),
    action: SCHEDULE_ACTIVITY_ACTIONS.REOPENED,
    scheduleVersion: 2,
    staff: {
      user: id(),
      fullName: 'Tarek Nabil',
      email: 'tarek.nabil@guc.edu.eg',
      role: ROLES.COORDINATOR,
    },
  })
  assert.deepEqual(await errorsOf(entry), ['reason'])
  entry.reason = 'Lab clash with a makeup exam'
  assert.deepEqual(await errorsOf(entry), [])
})

test('every request shares the decision fields and history', () => {
  const removal = new MandatoryRemovalRequest({
    student: id(),
    course: id(),
    term: id(),
    requestedBy: id(),
    reason: MANDATORY_REMOVAL_REASONS.RESTRICTED_PAIR,
    explanation: 'CSEN 601 and CSEN 602 in the same term',
  })
  for (const field of ['decidedBy', 'decidedAt', 'responseNote', 'history']) {
    assert.ok(MandatoryRemovalRequest.schema.path(field), field)
    assert.ok(Payment.schema.path(field), field)
  }
  assert.deepEqual(removal.history.toObject(), [])
})
