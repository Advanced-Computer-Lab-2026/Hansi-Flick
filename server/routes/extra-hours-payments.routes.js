import { Router } from 'express'
import { ROLES } from '../constants/index.js'
import {
  downloadPaymentReceiptPdf,
  getApprovedRequestById,
  getApprovedRequests,
  getPaymentReceipt,
  getPayments,
  getRequestHistory,
  postDefer,
  postPayNow,
  postRetry,
} from '../controllers/extra-hours-payments.controller.js'
import authenticate from '../middleware/authenticate.js'
import requireRole from '../middleware/require-role.js'

// Owner: Adham (reqs 88, 90-95, 97). Mounted at /api/extra-hours-payments in app.js.
const router = Router()
router.use(authenticate)

const student = requireRole(ROLES.ADVISING_STUDENT)
const viewHistoryRoles = requireRole(
  ROLES.ADVISING_STUDENT,
  ROLES.ADVISOR,
  ROLES.COORDINATOR,
  ROLES.ADMINISTRATOR,
)

// GET  /api/extra-hours-payments/requests            approved requests with cost (req 88)
// GET  /api/extra-hours-payments/requests/:id        one approved request
// GET  /api/extra-hours-payments/requests/:id/history status and decision history (req 95)
// POST /api/extra-hours-payments/requests/:id/pay-now  wallet or sandbox gateway (reqs 90, 91)
// POST /api/extra-hours-payments/requests/:id/defer    add to the next installment (reqs 90, 92)
// GET  /api/extra-hours-payments/payments            payment and deferred-charge history (req 97)
// GET  /api/extra-hours-payments/payments/:id/receipt view receipt/confirmation details (req 94)
// GET  /api/extra-hours-payments/payments/:id/receipt/pdf download receipt/confirmation PDF (req 94)
// POST /api/extra-hours-payments/payments/:id/retry  retry a failed or cancelled gateway payment (req 93)
router.get('/requests', student, getApprovedRequests)
router.get('/requests/:id', student, getApprovedRequestById)
router.get('/requests/:id/history', viewHistoryRoles, getRequestHistory)
router.post('/requests/:id/pay-now', student, postPayNow)
router.post('/requests/:id/defer', student, postDefer)
router.get('/payments', student, getPayments)
router.get('/payments/:id/receipt', student, getPaymentReceipt)
router.get('/payments/:id/receipt/pdf', student, downloadPaymentReceiptPdf)
router.post('/payments/:id/retry', student, postRetry)

export default router
