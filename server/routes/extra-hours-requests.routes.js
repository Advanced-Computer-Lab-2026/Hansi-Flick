import { Router } from 'express'
import { ROLES } from '../constants/index.js'
import {
  getRequestById,
  getRequests,
  getOptions,
  patchDecision,
  patchWithdraw,
  postRequest,
} from '../controllers/extra-hours-requests.controller.js'
import authenticate from '../middleware/authenticate.js'
import requireRole from '../middleware/require-role.js'

const router = Router()
router.use(authenticate)
router.get('/', requireRole(ROLES.ADVISOR, ROLES.COORDINATOR), getRequests)
router.get('/options', requireRole(ROLES.ADVISOR), getOptions)
router.get('/:id', requireRole(ROLES.ADVISOR, ROLES.COORDINATOR), getRequestById)
router.post('/', requireRole(ROLES.ADVISOR), postRequest)
router.patch('/:id/decision', requireRole(ROLES.COORDINATOR), patchDecision)
router.patch('/:id/withdraw', requireRole(ROLES.ADVISOR), patchWithdraw)

export default router
