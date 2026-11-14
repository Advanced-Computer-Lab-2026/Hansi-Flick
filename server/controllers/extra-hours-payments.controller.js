import {
  getApprovedRequest,
  getExtraHoursRequestHistory,
  getPaymentReceiptData,
  listApprovedRequests,
  listPayments,
} from '../services/extra-hours-payments.service.js'
import {
  deferToNextInstallment,
  payNow,
  retryPayment,
} from '../services/extra-hours-settlement.service.js'
import {
  generatePaymentReceiptPdf,
  receiptFilename,
} from '../services/payment-receipt-pdf.service.js'
import respond from '../utils/respond.js'

// Owner: Adham (reqs 88, 90-95, 97). Thin handlers: the rules live in the services.

// Req 88: the logged-in advising student's approved extra-hours requests.
export async function getApprovedRequests(req, res) {
  respond.success(res, {
    data: await listApprovedRequests(req.user),
    message: 'Approved extra-hours requests loaded',
  })
}

export async function getApprovedRequestById(req, res) {
  respond.success(res, {
    data: await getApprovedRequest(req.user, req.params.id),
    message: 'Extra-hours request loaded',
  })
}

// Req 95: View the status and decision history of an extra-hours request.
export async function getRequestHistory(req, res) {
  respond.success(res, {
    data: await getExtraHoursRequestHistory(req.user, req.params.id),
    message: 'Request history loaded',
  })
}

// Req 97: payment and deferred-charge history.
export async function getPayments(req, res) {
  respond.success(res, { data: await listPayments(req.user), message: 'Payment history loaded' })
}

// Reqs 90, 91: body { method: 'wallet' | 'gateway', gatewayOutcome? }
export async function postPayNow(req, res) {
  const { message, ...data } = await payNow(req.user, req.params.id, req.body)
  respond.success(res, { data, message, status: 201 })
}

// Req 92: body { confirm: true }
export async function postDefer(req, res) {
  const { message, ...data } = await deferToNextInstallment(req.user, req.params.id, req.body)
  respond.success(res, { data, message, status: 201 })
}

// Req 93: body { gatewayOutcome? }
export async function postRetry(req, res) {
  const { message, ...data } = await retryPayment(req.user, req.params.id, req.body)
  respond.success(res, { data, message, status: 201 })
}

// Req 94: View payment receipt or deferred confirmation data (JSON).
export async function getPaymentReceipt(req, res) {
  const data = await getPaymentReceiptData(req.user, req.params.id)
  respond.success(res, {
    data,
    message: 'Payment receipt loaded',
  })
}

// Req 94: Download official payment receipt or deferred confirmation PDF.
export async function downloadPaymentReceiptPdf(req, res) {
  const data = await getPaymentReceiptData(req.user, req.params.id)
  const buffer = await generatePaymentReceiptPdf(data)
  respond.attachment(res, {
    buffer,
    filename: receiptFilename(data.payment),
    contentType: 'application/pdf',
  })
}
