import mongoose from 'mongoose'
import {
  EXTRA_HOURS_DECISION,
  PAYMENT_METHODS,
  ROLES,
  SETTLEMENT_OPTIONS,
  SETTLEMENT_STATUS,
} from '../constants/index.js'
import { ExtraHoursRequest, Payment, User } from '../models/index.js'
import AppError from '../utils/app-error.js'

// Owner: Adham (reqs 88, 90-95, 97). Everything an advising student does with an
// approved extra-hours request after the Coordinator decides it: see its cost,
// pay now or defer, retry, download receipts/confirmations, and read status history.

// Settlement states in which the hours and courses count (reqs 91, 92): only after
// a successful payment, or once the deferred charge is confirmed.
const ACTIVE_SETTLEMENTS = [SETTLEMENT_STATUS.PAID, SETTLEMENT_STATUS.DEFERRED_TO_NEXT_INSTALLMENT]
const RETRYABLE_SETTLEMENTS = [SETTLEMENT_STATUS.FAILED, SETTLEMENT_STATUS.CANCELLED]

export function assertObjectId(id, what = 'ID') {
  if (!mongoose.isObjectIdOrHexString(id)) throw new AppError(400, `Invalid ${what}`)
}

const COURSE_FIELDS = 'code name creditHours'
const TERM_FIELDS = 'academicYear season'

// What the client shows for one payment attempt or deferred charge.
export function paymentView(payment) {
  return {
    _id: payment._id,
    extraHoursRequest: payment.extraHoursRequest,
    amount: payment.amount,
    settlementOption: payment.settlementOption,
    method: payment.method ?? null,
    status: payment.status,
    transactionReference: payment.transactionReference ?? null,
    failureReason: payment.failureReason ?? null,
    deferredReference: payment.deferredReference ?? null,
    installmentTerm: payment.installmentTerm ?? null,
    paidAt: payment.paidAt ?? null,
    createdAt: payment.createdAt,
  }
}

// An approved request as the student sees it (req 88): every line with its price,
// the total, and what they can do next. `latestPayment` is the newest attempt.
export function requestView(request, latestPayment = null) {
  const settlementStatus = request.settlementStatus ?? null
  return {
    _id: request._id,
    reference: request.reference,
    term: request.term,
    items: (request.items ?? []).map((item) => ({
      course: item.course,
      creditHours: item.creditHours,
      isRepeat: item.isRepeat,
      pricePerHour: item.pricePerHour,
      subtotal: item.subtotal,
    })),
    totalHours: request.totalHours,
    totalAmount: request.totalAmount,
    decision: request.decision,
    decidedAt: request.decidedAt ?? null,
    responseNote: request.responseNote ?? null,
    settlementStatus,
    settlementOption: request.settlementOption ?? null,
    hoursActive: ACTIVE_SETTLEMENTS.includes(settlementStatus),
    canChoose: settlementStatus === SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE,
    canRetry:
      RETRYABLE_SETTLEMENTS.includes(settlementStatus) &&
      latestPayment?.method === PAYMENT_METHODS.GATEWAY &&
      latestPayment.settlementOption === SETTLEMENT_OPTIONS.PAY_NOW,
    latestPayment: latestPayment ? paymentView(latestPayment) : null,
    history: request.history ?? [],
    createdAt: request.createdAt,
  }
}

function populateRequest(query) {
  return query
    .populate('items.course', COURSE_FIELDS)
    .populate('term', TERM_FIELDS)
    .populate('requestedBy', 'fullName email role')
    .populate('history.by', 'fullName email role')
}

// The newest Payment of each request, by request id.
async function latestPayments(requestIds) {
  const payments = await Payment.find({ extraHoursRequest: { $in: requestIds } })
    .sort({ createdAt: -1, _id: -1 })
    .lean()
  const latest = new Map()
  for (const payment of payments) {
    const key = String(payment.extraHoursRequest)
    if (!latest.has(key)) latest.set(key, payment)
  }
  return latest
}

// Req 88: the student's Coordinator-approved extra-hours requests, newest first.
// Pending, rejected and withdrawn requests are not payable, so they are not listed.
export async function listApprovedRequests(student) {
  const requests = await populateRequest(
    ExtraHoursRequest.find({ student: student._id, decision: EXTRA_HOURS_DECISION.APPROVED }).sort({
      createdAt: -1,
      _id: -1,
    }),
  ).lean()
  const latest = await latestPayments(requests.map((request) => request._id))
  return requests.map((request) => requestView(request, latest.get(String(request._id))))
}

// One approved request of this student, as a plain object.
export async function getApprovedRequest(student, id) {
  assertObjectId(id, 'request ID')
  const request = await populateRequest(
    ExtraHoursRequest.findOne({
      _id: id,
      student: student._id,
      decision: EXTRA_HOURS_DECISION.APPROVED,
    }),
  ).lean()
  if (!request) throw new AppError(404, 'Approved extra-hours request not found')
  const latest = await latestPayments([request._id])
  return requestView(request, latest.get(String(request._id)))
}

// Req 97: every pay-now attempt and deferred charge of the student, newest first,
// each with its settlement option and status.
export async function listPayments(student) {
  const payments = await Payment.find({ student: student._id })
    .sort({ createdAt: -1, _id: -1 })
    .populate('extraHoursRequest', 'reference totalAmount totalHours')
    .populate('installmentTerm', TERM_FIELDS)
    .lean()
  return payments.map((payment) => ({
    ...paymentView(payment),
    extraHoursRequest: payment.extraHoursRequest
      ? {
          _id: payment.extraHoursRequest._id,
          reference: payment.extraHoursRequest.reference,
          totalHours: payment.extraHoursRequest.totalHours,
        }
      : null,
  }))
}

// Req 94: Load payment receipt data (or deferred confirmation data) for viewing or PDF export.
export async function getPaymentReceiptData(student, paymentId) {
  assertObjectId(paymentId, 'payment ID')
  const payment = await Payment.findById(paymentId).populate('installmentTerm', TERM_FIELDS).lean()
  if (!payment) throw new AppError(404, 'Payment not found')

  // Advising students may only view their own payment receipts/confirmations.
  if (student.role === ROLES.ADVISING_STUDENT && String(payment.student) !== String(student._id)) {
    throw new AppError(403, 'You may view only your own payment receipts')
  }

  const [request, studentUser] = await Promise.all([
    ExtraHoursRequest.findById(payment.extraHoursRequest)
      .populate('items.course', COURSE_FIELDS)
      .populate('term', TERM_FIELDS)
      .lean(),
    User.findById(payment.student).select('fullName studentId email').lean(),
  ])

  return {
    payment: paymentView(payment),
    request,
    student: studentUser,
    installmentTerm: payment.installmentTerm,
  }
}

// Req 95: View the status and decision history of an extra-hours request.
// Advisors can view history for students currently assigned to them.
export async function getExtraHoursRequestHistory(user, requestId) {
  assertObjectId(requestId, 'request ID')
  const request = await ExtraHoursRequest.findById(requestId)
    .populate('items.course', COURSE_FIELDS)
    .populate('term', TERM_FIELDS)
    .populate('student', 'fullName studentId email')
    .populate('requestedBy', 'fullName email role')
    .populate('decidedBy', 'fullName email role')
    .populate('history.by', 'fullName email role')
    .lean()

  if (!request) throw new AppError(404, 'Extra-hours request not found')

  if (
    user.role === ROLES.ADVISING_STUDENT &&
    String(request.student?._id ?? request.student) !== String(user._id)
  ) {
    throw new AppError(403, 'You may view only your own requests')
  }
  if (user.role === ROLES.ADVISOR) {
    const assigned =
      request.student &&
      (await User.exists({
        _id: request.student._id,
        assignedAdvisor: user._id,
      }))
    if (!assigned) throw new AppError(403, 'You may view history only for your assigned students')
  }

  return {
    _id: request._id,
    reference: request.reference,
    student: request.student,
    term: request.term,
    items: request.items,
    totalHours: request.totalHours,
    totalAmount: request.totalAmount,
    decision: request.decision,
    decidedAt: request.decidedAt,
    decidedBy: request.decidedBy,
    responseNote: request.responseNote,
    settlementStatus: request.settlementStatus,
    settlementOption: request.settlementOption,
    history: (request.history ?? []).sort((a, b) => new Date(b.at) - new Date(a.at)),
  }
}

// Used by the pay, defer and retry actions: this student's approved request, as a
// document so the action can change its settlement status and save it.
export async function loadSettleableRequest(student, id) {
  assertObjectId(id, 'request ID')
  const request = await ExtraHoursRequest.findOne({
    _id: id,
    student: student._id,
    decision: EXTRA_HOURS_DECISION.APPROVED,
  })
  if (!request) throw new AppError(404, 'Approved extra-hours request not found')
  return request
}

export { ACTIVE_SETTLEMENTS, RETRYABLE_SETTLEMENTS }
