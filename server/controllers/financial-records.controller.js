// Financial records module (reqs 98-102 and 127).
import { Payment } from '../models/index.js'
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

function financialRecordPopulate(query) {
  return query.populate('student', 'fullName studentId').populate('extraHoursRequest', 'reference')
}

export async function getFinancialRecords(req, res) {
  // Fetch all payments, populating the student and the original request for full details
  const payments = await financialRecordPopulate(Payment.find({})).sort({ createdAt: -1 }).lean()

  // Map the database records to the format required by Req 98
  const data = payments.map(financialRecordData)

  respond.success(res, { data })
}

export async function getFinancialRecord(req, res) {
  const payment = await financialRecordPopulate(Payment.findById(req.params.id)).lean()
  if (!payment) throw new AppError(404, 'Financial record not found')

  respond.success(res, { data: financialRecordData(payment) })
}
