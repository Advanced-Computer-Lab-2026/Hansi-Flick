import { Payment } from '../models/index.js';
import respond from '../utils/respond.js';

export async function getFinancialRecords(req, res) {
  // Fetch all payments, populating the student and the original request for full details
  const payments = await Payment.find({})
    .populate('student', 'fullName email')
    .populate('extraHoursRequest', 'id')
    .sort({ createdAt: -1 })
    .lean();

  // Map the database records to the format required by Req 98
  const data = payments.map(p => ({
    _id: p._id,
    student: p.student?.fullName || 'Unknown Student',
    request: p.extraHoursRequest?._id || 'N/A',
    amount: p.amount,
    settlementOption: p.settlementOption,
    // Use transactionReference for 'Pay Now' and deferredReference for 'Deferred'
    reference: p.transactionReference || p.deferredReference || 'N/A',
    date: p.createdAt,
    status: p.status,
  }));

  respond.success(res, { data });
}
