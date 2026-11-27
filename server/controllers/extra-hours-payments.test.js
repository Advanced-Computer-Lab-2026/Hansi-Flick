import assert from 'node:assert/strict'
import { test } from 'node:test'
import mongoose from 'mongoose'
import {
  EXTRA_HOURS_DECISION,
  PAYMENT_METHODS,
  PAYMENT_STATUS,
  SETTLEMENT_OPTIONS,
  SETTLEMENT_STATUS,
} from '../constants/index.js'
import { ExtraHoursRequest, Payment } from '../models/index.js'
import {
  generatePaymentReceiptPdf,
  receiptFilename,
} from '../services/payment-receipt-pdf.service.js'
import { GATEWAY_TEST_OUTCOMES, chargeSandboxGateway } from '../services/sandbox-gateway.service.js'

const id = () => new mongoose.Types.ObjectId()

test('sandbox gateway returns expected test outcomes without storing card data', () => {
  const approved = chargeSandboxGateway({ outcome: GATEWAY_TEST_OUTCOMES.APPROVE })
  assert.equal(approved.status, PAYMENT_STATUS.PAID)
  assert.match(approved.transactionReference, /^sandbox_txn_[0-9A-F]{8}$/)
  assert.equal(approved.failureReason, undefined)

  const declined = chargeSandboxGateway({ outcome: GATEWAY_TEST_OUTCOMES.DECLINE })
  assert.equal(declined.status, PAYMENT_STATUS.FAILED)
  assert.equal(declined.transactionReference, undefined)
  assert.equal(declined.failureReason, 'Card declined (sandbox)')

  const cancelled = chargeSandboxGateway({ outcome: GATEWAY_TEST_OUTCOMES.CANCEL })
  assert.equal(cancelled.status, PAYMENT_STATUS.CANCELLED)
  assert.equal(cancelled.transactionReference, undefined)
  assert.equal(cancelled.failureReason, 'Payment cancelled at the gateway (sandbox)')
})

test('receiptFilename provides distinctive filenames for receipts and deferred confirmations', () => {
  const paid = {
    settlementOption: SETTLEMENT_OPTIONS.PAY_NOW,
    transactionReference: 'sandbox_txn_ABCD1234',
  }
  assert.equal(receiptFilename(paid), 'payment-receipt-sandbox_txn_ABCD1234.pdf')

  const deferred = {
    settlementOption: SETTLEMENT_OPTIONS.NEXT_INSTALLMENT,
    deferredReference: 'DEF-0005',
  }
  assert.equal(receiptFilename(deferred), 'deferred-confirmation-DEF-0005.pdf')
})

test('generatePaymentReceiptPdf produces a valid PDF buffer for paid payments', async () => {
  const student = {
    fullName: 'Ahmed Hossam',
    studentId: '64-12345',
    email: 'ahmed@student.guc.edu.eg',
  }
  const request = {
    reference: 'EH-0001',
    items: [
      {
        course: { code: 'CSEN 602', name: 'Software Engineering' },
        creditHours: 1,
        isRepeat: false,
        pricePerHour: 800,
        subtotal: 800,
      },
    ],
    totalAmount: 800,
  }
  const payment = {
    _id: id(),
    status: PAYMENT_STATUS.PAID,
    settlementOption: SETTLEMENT_OPTIONS.PAY_NOW,
    method: PAYMENT_METHODS.WALLET,
    amount: 800,
    transactionReference: 'WT-12345',
    paidAt: new Date(),
  }

  const pdf = await generatePaymentReceiptPdf({ payment, request, student })
  assert.ok(Buffer.isBuffer(pdf))
  assert.equal(pdf.subarray(0, 5).toString('utf8'), '%PDF-')
})

test('generatePaymentReceiptPdf produces a valid PDF buffer for deferred charges', async () => {
  const student = {
    fullName: 'Hassan Ibrahim',
    studentId: '64-67890',
    email: 'hassan@student.guc.edu.eg',
  }
  const request = {
    reference: 'EH-0004',
    items: [
      {
        course: { code: 'CSEN 704', name: 'Advanced Computer Lab' },
        creditHours: 4,
        isRepeat: true,
        pricePerHour: 1000,
        subtotal: 4000,
      },
    ],
    totalAmount: 4000,
  }
  const payment = {
    _id: id(),
    status: PAYMENT_STATUS.OUTSTANDING,
    settlementOption: SETTLEMENT_OPTIONS.NEXT_INSTALLMENT,
    amount: 4000,
    deferredReference: 'DEF-0001',
    createdAt: new Date(),
  }
  const installmentTerm = { academicYear: '2026/2027', season: 'spring' }

  const pdf = await generatePaymentReceiptPdf({ payment, request, student, installmentTerm })
  assert.ok(Buffer.isBuffer(pdf))
  assert.equal(pdf.subarray(0, 5).toString('utf8'), '%PDF-')
})

test('generatePaymentReceiptPdf throws 400 for failed or pending payments', async () => {
  const payment = {
    _id: id(),
    status: PAYMENT_STATUS.FAILED,
    settlementOption: SETTLEMENT_OPTIONS.PAY_NOW,
  }
  await assert.rejects(
    () => generatePaymentReceiptPdf({ payment }),
    (err) => err.statusCode === 400,
  )
})

test('Payment schema enforces transactionReference when paid, and deferredReference for next installment', async () => {
  const paidWithoutRef = new Payment({
    extraHoursRequest: id(),
    student: id(),
    amount: 800,
    settlementOption: SETTLEMENT_OPTIONS.PAY_NOW,
    method: PAYMENT_METHODS.WALLET,
    status: PAYMENT_STATUS.PAID,
  })
  let errors = []
  try {
    await paidWithoutRef.validate()
  } catch (err) {
    errors = Object.keys(err.errors)
  }
  assert.ok(errors.includes('transactionReference'))

  const validPaid = new Payment({
    extraHoursRequest: id(),
    student: id(),
    amount: 800,
    settlementOption: SETTLEMENT_OPTIONS.PAY_NOW,
    method: PAYMENT_METHODS.WALLET,
    status: PAYMENT_STATUS.PAID,
    transactionReference: 'TXN-1234',
  })
  await validPaid.validate()

  const deferredWithoutRef = new Payment({
    extraHoursRequest: id(),
    student: id(),
    amount: 800,
    settlementOption: SETTLEMENT_OPTIONS.NEXT_INSTALLMENT,
    status: PAYMENT_STATUS.OUTSTANDING,
  })
  try {
    await deferredWithoutRef.validate()
  } catch (err) {
    errors = Object.keys(err.errors)
  }
  assert.ok(errors.includes('deferredReference'))
  assert.ok(errors.includes('installmentTerm'))
})

test('ExtraHoursRequest only allows settlementStatus when decision is APPROVED', async () => {
  const pending = new ExtraHoursRequest({
    reference: 'EH-TEST',
    student: id(),
    term: id(),
    requestedBy: id(),
    items: [{ course: id(), creditHours: 1 }],
    decision: EXTRA_HOURS_DECISION.PENDING,
    settlementStatus: SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE,
  })
  let errors = []
  try {
    await pending.validate()
  } catch (err) {
    errors = Object.keys(err.errors)
  }
  assert.ok(errors.includes('settlementStatus'))
})
