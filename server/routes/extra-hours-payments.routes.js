import { Router } from 'express'
import { ROLES } from '../constants/index.js'
import {
  getApprovedRequestById,
  getApprovedRequests,
  getPayments,
} from '../controllers/extra-hours-payments.controller.js'
import authenticate from '../middleware/authenticate.js'
import requireRole from '../middleware/require-role.js'

// Owner: Adham (reqs 88, 90-95, 97). Mounted at /api/extra-hours-payments in app.js.
const router = Router()
router.use(authenticate)

const student = requireRole(ROLES.ADVISING_STUDENT)

// GET /api/extra-hours-payments/requests            approved requests with cost (req 88)
// GET /api/extra-hours-payments/requests/:id        one approved request
// GET /api/extra-hours-payments/payments            payment and deferred-charge history (req 97)
router.get('/requests', student, getApprovedRequests)
router.get('/requests/:id', student, getApprovedRequestById)
router.get('/payments', student, getPayments)

export default router
