// Financial records module (reqs 98-102 and 127).
import { EXTRA_HOURS_DECISION, SETTLEMENT_STATUS } from '../constants/index.js'
import { Payment } from '../models/index.js'
import {
  FINANCIAL_RECORD_REVERSAL,
  getFinancialRecordReversalAction,
  reverseFinancialRecord,
} from '../services/financial-record-reversal.service.js'
import AppError from '../utils/app-error.js'
import respond from '../utils/respond.js'

function financialRecordData(p) {
  return {
    _id: p._id,
    student: p.student?.fullName || 'Unknown Student',
    studentId: p.student?.studentId || 'N/A',
    request: p.extraHoursRequest?.reference || 'N/A',
    requestId: p.extraHoursRequest?._id || 'N/A',
    amount: p.amount,
    settlementOption: p.settlementOption,
    transactionReference: p.transactionReference || null,
    deferredReference: p.deferredReference || null,
    // Use transactionReference for 'Pay Now' and deferredReference for 'Deferred'.
    reference: p.transactionReference || p.deferredReference || 'N/A',
    date: p.createdAt,
    status: p.status,
  }
}

function financialRecordPopulate(query, requestFields = 'reference') {
  return query
    .populate('student', 'fullName studentId')
    .populate('extraHoursRequest', requestFields)
}

function reversalActionForDetails(payment) {
  const action = getFinancialRecordReversalAction(payment)
  if (!action || !Number.isFinite(payment.amount) || payment.amount < 0.01) return null

  const request = payment.extraHoursRequest
  const expectedSettlement =
    action === FINANCIAL_RECORD_REVERSAL.REFUND
      ? SETTLEMENT_STATUS.PAID
      : SETTLEMENT_STATUS.DEFERRED_TO_NEXT_INSTALLMENT
  if (
    !payment.student?._id ||
    !request ||
    String(request.student) !== String(payment.student._id) ||
    request.decision !== EXTRA_HOURS_DECISION.APPROVED ||
    request.settlementOption !== payment.settlementOption ||
    request.settlementStatus !== expectedSettlement
  ) {
    return null
  }
  return action
}

export async function getFinancialRecords(req, res) {
  // Fetch all payments, populating the student and the original request for full details
  const payments = await financialRecordPopulate(Payment.find({})).sort({ createdAt: -1 }).lean()

  // Map the database records to the format required by Req 98
  const data = payments.map(financialRecordData)

  respond.success(res, { data })
}

export async function getFinancialRecord(req, res) {
  const payment = await financialRecordPopulate(
    Payment.findById(req.params.id),
    'reference student decision settlementOption settlementStatus',
  ).lean()
  if (!payment) throw new AppError(404, 'Financial record not found')

  respond.success(res, {
    data: {
      ...financialRecordData(payment),
      reversalAction: reversalActionForDetails(payment),
      reversedAt: payment.reversedAt ?? null,
    },
  })
}

export async function reverseFinancialRecordController(req, res) {
  const data = await reverseFinancialRecord(req.user, req.params.id, req.body?.action)
  const message =
    data.action === FINANCIAL_RECORD_REVERSAL.REFUND
      ? 'Payment refunded to the student wallet'
      : 'Deferred charge removed from the next installment'
  respond.success(res, { data, message })
}
