import mongoose from 'mongoose'
import {
  NOTIFICATION_TYPES,
  PAYMENT_METHODS,
  PAYMENT_STATUS,
  REFERENCE_PREFIXES,
  SETTLEMENT_OPTIONS,
  SETTLEMENT_STATUS,
  TRANSACTION_TYPES,
} from '../constants/index.js'
import { Payment, Term, Wallet, WalletTransaction } from '../models/index.js'
import AppError from '../utils/app-error.js'
import { nextReference } from '../utils/next-reference.js'
import {
  RETRYABLE_SETTLEMENTS,
  assertObjectId,
  getApprovedRequest,
  loadSettleableRequest,
  paymentView,
} from './extra-hours-payments.service.js'
import { notify } from './notification.service.js'
import {
  GATEWAY_TEST_OUTCOMES,
  chargeSandboxGateway,
  isGatewayTestOutcome,
} from './sandbox-gateway.service.js'

// Owner: Adham (reqs 90-93). How an approved extra-hours request is settled:
// pay now by wallet or sandbox gateway (reqs 90, 91), add it to the next
// installment (req 92), or retry a failed or cancelled gateway payment (req 93).
// Every attempt is its own Payment; the request's settlementStatus follows it.

const SETTLEMENT_FOR_PAYMENT = Object.freeze({
  [PAYMENT_STATUS.PAID]: SETTLEMENT_STATUS.PAID,
  [PAYMENT_STATUS.FAILED]: SETTLEMENT_STATUS.FAILED,
  [PAYMENT_STATUS.CANCELLED]: SETTLEMENT_STATUS.CANCELLED,
})

const NOT_AWAITING_MESSAGES = Object.freeze({
  [SETTLEMENT_STATUS.PAID]: 'This request is already paid',
  [SETTLEMENT_STATUS.DEFERRED_TO_NEXT_INSTALLMENT]:
    'This request was already added to your next installment',
  [SETTLEMENT_STATUS.FAILED]:
    'The last payment did not go through. Retry it from your payment history',
  [SETTLEMENT_STATUS.CANCELLED]:
    'The last payment did not go through. Retry it from your payment history',
  [SETTLEMENT_STATUS.REFUNDED]: 'This request was refunded',
})

// One action per request at a time, so a double click cannot charge the wallet twice.
const inFlight = new Set()
async function exclusive(requestId, action) {
  const key = String(requestId)
  if (inFlight.has(key)) {
    throw new AppError(409, 'A payment for this request is already being processed')
  }
  inFlight.add(key)
  try {
    return await action()
  } finally {
    inFlight.delete(key)
  }
}

const money = (amount) => `${amount} EGP`

// Notifications never undo a payment that already happened.
async function notifySafely(...args) {
  try {
    await notify(...args)
  } catch (error) {
    console.error('Could not send the payment notification:', error.message)
  }
}

// Req 90: until one option is confirmed the request stays "Awaiting payment choice".
function assertAwaitingChoice(request) {
  if (request.settlementStatus !== SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE) {
    throw new AppError(
      409,
      NOT_AWAITING_MESSAGES[request.settlementStatus] ??
        'This request is not waiting for a payment choice',
    )
  }
}

// The request's settlement status follows its latest payment, with a history entry.
async function saveRequestSettlement(request, user, { option, status, note }) {
  request.settlementOption = option
  request.changeStatus(status, user, note, 'settlementStatus')
  await request.save()
}

// Req 91: pay the whole amount from the wallet. The balance is checked and taken in
// one database step, so two payments can never spend the same money.
async function payWithWallet(request, student) {
  const amount = request.totalAmount
  const wallet = await Wallet.findOneAndUpdate(
    { student: student._id, balance: { $gte: amount } },
    { $inc: { balance: -amount } },
    { new: true },
  )
  if (!wallet) {
    const current = await Wallet.findOne({ student: student._id })
    throw new AppError(
      409,
      `Your wallet balance (${money(current?.balance ?? 0)}) is not enough to pay ${money(amount)}`,
    )
  }

  const paymentId = new mongoose.Types.ObjectId()
  let transaction
  try {
    // A readable reference like the gateway's and deferred charges' ("WAL-0001").
    const reference = await nextReference(REFERENCE_PREFIXES.WALLET_PAYMENT)
    transaction = await WalletTransaction.create({
      wallet: wallet._id,
      student: student._id,
      type: TRANSACTION_TYPES.PAYMENT_DEBIT,
      amount,
      resultingBalance: wallet.balance,
      relatedModel: 'Payment',
      relatedId: paymentId,
      description: `Payment for extra-hours request ${request.reference}`,
    })
    const payment = new Payment({
      _id: paymentId,
      extraHoursRequest: request._id,
      student: student._id,
      amount,
      settlementOption: SETTLEMENT_OPTIONS.PAY_NOW,
      method: PAYMENT_METHODS.WALLET,
      transactionReference: reference,
      walletTransaction: transaction._id,
      paidAt: new Date(),
    })
    payment.changeStatus(PAYMENT_STATUS.PAID, student)
    await payment.save()
    await saveRequestSettlement(request, student, {
      option: SETTLEMENT_OPTIONS.PAY_NOW,
      status: SETTLEMENT_STATUS.PAID,
    })
    return payment
  } catch (error) {
    // Put everything back: no payment record, no debit, no money lost.
    await Payment.deleteOne({ _id: paymentId })
    if (transaction) await WalletTransaction.deleteOne({ _id: transaction._id })
    await Wallet.updateOne({ _id: wallet._id }, { $inc: { balance: amount } })
    throw error
  }
}

// Reqs 91, 93: one attempt at the sandbox gateway. The result decides whether the
// request is paid, failed or cancelled; a retry calls this again as a new Payment.
async function payWithGateway(request, student, gatewayOutcome = GATEWAY_TEST_OUTCOMES.APPROVE) {
  if (!isGatewayTestOutcome(gatewayOutcome)) {
    throw new AppError(400, 'Choose a sandbox test outcome: approve, decline or cancel')
  }
  const result = chargeSandboxGateway({ outcome: gatewayOutcome })

  const payment = new Payment({
    extraHoursRequest: request._id,
    student: student._id,
    amount: request.totalAmount,
    settlementOption: SETTLEMENT_OPTIONS.PAY_NOW,
    method: PAYMENT_METHODS.GATEWAY,
    transactionReference: result.transactionReference,
    failureReason: result.failureReason,
    paidAt: result.status === PAYMENT_STATUS.PAID ? new Date() : undefined,
  })
  payment.changeStatus(PAYMENT_STATUS.PENDING, student)
  payment.changeStatus(result.status, student, result.failureReason)
  await payment.save()

  try {
    await saveRequestSettlement(request, student, {
      option: SETTLEMENT_OPTIONS.PAY_NOW,
      status: SETTLEMENT_FOR_PAYMENT[result.status],
      note: result.failureReason,
    })
  } catch (error) {
    await Payment.deleteOne({ _id: payment._id })
    throw error
  }
  return payment
}

async function notifyPaid(request, student, payment) {
  if (payment.status !== PAYMENT_STATUS.PAID) return
  await notifySafely(
    student,
    NOTIFICATION_TYPES.PAYMENT_COMPLETED,
    `Your payment of ${money(payment.amount)} for extra-hours request ${request.reference} was received. The approved hours are now active.`,
    { link: '/payments' },
  )
}

const resultMessage = (payment) =>
  payment.status === PAYMENT_STATUS.PAID
    ? 'Payment completed'
    : `Payment ${payment.status}: ${payment.failureReason}`

// Reqs 90, 91: pay the approved amount now by wallet or the sandbox gateway.
export function payNow(student, requestId, { method, gatewayOutcome } = {}) {
  assertObjectId(requestId, 'request ID')
  if (!Object.values(PAYMENT_METHODS).includes(method)) {
    throw new AppError(400, 'Choose the wallet or the payment gateway')
  }
  return exclusive(requestId, async () => {
    const request = await loadSettleableRequest(student, requestId)
    assertAwaitingChoice(request)
    const payment =
      method === PAYMENT_METHODS.WALLET
        ? await payWithWallet(request, student)
        : await payWithGateway(request, student, gatewayOutcome)
    await notifyPaid(request, student, payment)
    return {
      request: await getApprovedRequest(student, requestId),
      payment: paymentView(payment),
      message: resultMessage(payment),
    }
  })
}

// The term whose installment the amount is added to: the first term after the one
// the request was made in.
async function nextInstallmentTerm(termId) {
  const term = await Term.findById(termId)
  const next = term
    ? await Term.findOne({ termStart: { $gt: term.termEnd } }).sort({ termStart: 1 })
    : null
  if (!next) {
    throw new AppError(
      409,
      'The next term is not set up yet, so the amount cannot be added to its installment. Ask the administrator to create it',
    )
  }
  return next
}

// Req 92: confirm that the amount is added to the next installment. This creates an
// outstanding deferred charge and activates the hours at once. It is never also
// charged to the wallet or gateway: no Payment of another kind is created.
export function deferToNextInstallment(student, requestId, { confirm } = {}) {
  assertObjectId(requestId, 'request ID')
  if (confirm !== true) {
    throw new AppError(400, 'Confirm that the amount will be added to your next installment')
  }
  return exclusive(requestId, async () => {
    const request = await loadSettleableRequest(student, requestId)
    assertAwaitingChoice(request)
    const installmentTerm = await nextInstallmentTerm(request.term)
    const deferredReference = await nextReference(REFERENCE_PREFIXES.DEFERRED_CHARGE)

    const payment = new Payment({
      extraHoursRequest: request._id,
      student: student._id,
      amount: request.totalAmount,
      settlementOption: SETTLEMENT_OPTIONS.NEXT_INSTALLMENT,
      deferredReference,
      installmentTerm: installmentTerm._id,
    })
    payment.changeStatus(PAYMENT_STATUS.OUTSTANDING, student)
    await payment.save()
    try {
      await saveRequestSettlement(request, student, {
        option: SETTLEMENT_OPTIONS.NEXT_INSTALLMENT,
        status: SETTLEMENT_STATUS.DEFERRED_TO_NEXT_INSTALLMENT,
      })
    } catch (error) {
      await Payment.deleteOne({ _id: payment._id })
      throw error
    }

    await notifySafely(
      student,
      NOTIFICATION_TYPES.DEFERRED_CHARGE_CREATED,
      `${money(payment.amount)} for extra-hours request ${request.reference} was added to your next installment (${deferredReference}). The approved hours are now active.`,
      { link: '/payments' },
    )
    return {
      request: await getApprovedRequest(student, requestId),
      payment: paymentView(payment),
      message: 'Added to your next installment',
    }
  })
}

// Req 93: retry a failed or cancelled gateway payment. Only the newest attempt of a
// request can be retried, and the retry is a new Payment (the old one stays).
export async function retryPayment(student, paymentId, { gatewayOutcome } = {}) {
  assertObjectId(paymentId, 'payment ID')
  const previous = await Payment.findOne({ _id: paymentId, student: student._id }).lean()
  if (!previous) throw new AppError(404, 'Payment not found')

  return exclusive(previous.extraHoursRequest, async () => {
    const request = await loadSettleableRequest(student, previous.extraHoursRequest)
    if (!RETRYABLE_SETTLEMENTS.includes(request.settlementStatus)) {
      throw new AppError(409, 'Only a failed or cancelled payment can be retried')
    }
    const latest = await Payment.findOne({ extraHoursRequest: request._id })
      .sort({ createdAt: -1, _id: -1 })
      .lean()
    if (String(latest._id) !== String(previous._id)) {
      throw new AppError(409, 'Only the latest payment attempt can be retried')
    }
    if (
      latest.method !== PAYMENT_METHODS.GATEWAY ||
      latest.settlementOption !== SETTLEMENT_OPTIONS.PAY_NOW ||
      ![PAYMENT_STATUS.FAILED, PAYMENT_STATUS.CANCELLED].includes(latest.status)
    ) {
      throw new AppError(409, 'Only a failed or cancelled gateway payment can be retried')
    }

    const payment = await payWithGateway(request, student, gatewayOutcome)
    await notifyPaid(request, student, payment)
    return {
      request: await getApprovedRequest(student, request._id),
      payment: paymentView(payment),
      message: resultMessage(payment),
    }
  })
}
