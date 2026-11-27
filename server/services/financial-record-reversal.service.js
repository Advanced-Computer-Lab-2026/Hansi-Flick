import mongoose from 'mongoose'
import {
  EXTRA_HOURS_DECISION,
  PAYMENT_STATUS,
  ROLES,
  SCHEDULE_STATUS,
  SETTLEMENT_OPTIONS,
  SETTLEMENT_STATUS,
  TRANSACTION_TYPES,
} from '../constants/index.js'
import {
  ExtraHoursRequest,
  Payment,
  Slot,
  StudentSchedule,
  Term,
  Wallet,
  WalletTransaction,
} from '../models/index.js'
import AppError from '../utils/app-error.js'

export const FINANCIAL_RECORD_REVERSAL = Object.freeze({
  REFUND: 'refund',
  CANCEL_DEFERRED_CHARGE: 'cancelDeferredCharge',
})

export function getFinancialRecordReversalAction(payment) {
  if (!payment || payment.reversedAt || payment.reversedBy || payment.refundWalletTransaction) {
    return null
  }

  if (
    payment.status === PAYMENT_STATUS.PAID &&
    payment.settlementOption === SETTLEMENT_OPTIONS.PAY_NOW
  ) {
    return FINANCIAL_RECORD_REVERSAL.REFUND
  }

  if (
    payment.status === PAYMENT_STATUS.OUTSTANDING &&
    payment.settlementOption === SETTLEMENT_OPTIONS.NEXT_INSTALLMENT &&
    payment.deferredReference?.trim()
  ) {
    return FINANCIAL_RECORD_REVERSAL.CANCEL_DEFERRED_CHARGE
  }

  return null
}

export async function removeReversedRequestCourses(request, session) {
  if (!session?.inTransaction()) {
    throw new Error('Schedule cleanup requires an active reversal transaction')
  }

  // Use the same term lock as the schedule builder, even when there are no linked entries yet.
  const term = await Term.findById(request.term).session(session)
  if (!term) throw new AppError(409, 'The extra-hours request term could not be found')
  term.increment()
  await term.save({ session })

  const schedule = await StudentSchedule.findOne({
    student: request.student,
    term: request.term,
  }).session(session)
  if (!schedule) return 0
  // Req 102 (PM, 2026-11-16): a processed schedule is final, so the reversal fails
  // until the schedule is reopened (back to draft); then its added courses are removed.
  if (schedule.status === SCHEDULE_STATUS.PROCESSED) {
    throw new AppError(
      409,
      "The student's schedule is processed. Reopen it first, then refund or cancel the charge",
    )
  }

  const requestId = String(request._id)
  const isLinked = (entry) => String(entry.extraHoursRequest) === requestId
  const removed = schedule.entries.filter(isLinked)
  if (removed.length === 0) return 0

  const kept = schedule.entries.filter((entry) => !isLinked(entry))
  const usedSlots = new Set(kept.flatMap((entry) => entry.slots.map((slotId) => String(slotId))))
  for (const entry of removed) {
    for (const slotId of entry.slots) {
      const key = String(slotId)
      if (usedSlots.has(key)) {
        throw new AppError(409, 'The schedule contains duplicate assigned slots')
      }
      usedSlots.add(key)

      const released = await Slot.updateOne(
        { _id: slotId, offering: entry.offering, term: request.term, assignedCount: { $gt: 0 } },
        { $inc: { assignedCount: -1 } },
        { session },
      )
      if (released.modifiedCount !== 1) {
        throw new AppError(409, 'An assigned seat could not be released')
      }
    }
  }

  schedule.entries = kept
  schedule.increment()
  await schedule.save({ session })
  return removed.length
}

async function creditRefundToWallet(payment, request, session) {
  // An advising student who paid through the gateway might not have a wallet document yet.
  const wallet = await Wallet.findOneAndUpdate(
    { student: payment.student },
    { $inc: { balance: payment.amount } },
    { new: true, upsert: true, session },
  )
  const credit = new WalletTransaction({
    wallet: wallet._id,
    student: payment.student,
    type: TRANSACTION_TYPES.REFUND_CREDIT,
    amount: payment.amount,
    resultingBalance: wallet.balance,
    relatedModel: 'Payment',
    relatedId: payment._id,
    description: `Refund for extra-hours request ${request.reference}`,
  })
  await credit.save({ session })
  return credit._id
}

export async function reverseFinancialRecord(user, paymentId, action) {
  if (!user?._id || ![ROLES.COORDINATOR, ROLES.ADMINISTRATOR].includes(user.role)) {
    throw new AppError(403, 'Only Coordinators and Administrators can reverse financial records')
  }
  if (!mongoose.isObjectIdOrHexString(paymentId)) {
    throw new AppError(400, 'Invalid financial record ID')
  }
  if (!Object.values(FINANCIAL_RECORD_REVERSAL).includes(action)) {
    throw new AppError(400, 'Choose a valid financial record action')
  }

  return mongoose.connection.transaction(async (session) => {
    const payment = await Payment.findById(paymentId).session(session)
    if (!payment) throw new AppError(404, 'Financial record not found')
    if (getFinancialRecordReversalAction(payment) !== action) {
      throw new AppError(409, 'This financial record is no longer eligible for this action')
    }
    if (!Number.isFinite(payment.amount) || payment.amount < 0.01) {
      throw new AppError(409, 'The financial record has an invalid amount')
    }

    const isRefund = action === FINANCIAL_RECORD_REVERSAL.REFUND
    const expectedSettlement = isRefund
      ? SETTLEMENT_STATUS.PAID
      : SETTLEMENT_STATUS.DEFERRED_TO_NEXT_INSTALLMENT
    const request = await ExtraHoursRequest.findOne({
      _id: payment.extraHoursRequest,
      student: payment.student,
      decision: EXTRA_HOURS_DECISION.APPROVED,
      settlementOption: payment.settlementOption,
      settlementStatus: expectedSettlement,
    }).session(session)
    if (!request) throw new AppError(409, 'The linked request no longer has this active settlement')

    const settlementStatus = isRefund ? SETTLEMENT_STATUS.REFUNDED : SETTLEMENT_STATUS.CANCELLED
    const paymentStatus = isRefund ? PAYMENT_STATUS.REFUNDED : PAYMENT_STATUS.CANCELLED
    const note = isRefund ? 'Refunded to the student wallet' : 'Removed from the next installment'

    // A concurrent reversal must also write this request, so it must recheck eligibility.
    request.changeStatus(settlementStatus, user, note, 'settlementStatus')
    await request.save({ session })
    const removedCourseCount = await removeReversedRequestCourses(request, session)

    if (isRefund) {
      payment.refundWalletTransaction = await creditRefundToWallet(payment, request, session)
    }
    payment.reversedAt = new Date()
    payment.reversedBy = user._id
    payment.changeStatus(paymentStatus, user, note)
    await payment.save({ session })

    return {
      _id: payment._id,
      action,
      status: payment.status,
      settlementStatus,
      reversedAt: payment.reversedAt,
      removedCourseCount,
    }
  })
}
