import { Router } from 'express'
import { ROLES } from '../constants/index.js'
import * as controller from '../controllers/swap-requests.controller.js'
import authenticate from '../middleware/authenticate.js'
import requireRole from '../middleware/require-role.js'

// Owner: Goda (reqs 35-39). Mounted at /api/swap-requests in app.js.
// Whole-schedule swaps are for normal students only.
const router = Router()
router.use(authenticate, requireRole(ROLES.NORMAL_STUDENT))

router.post('/', controller.submit) // req 35
router.get('/open', controller.listOpen) // req 36 (?term=)
router.post('/:id/complete', controller.complete) // req 37
router.get('/mine', controller.listMine) // req 38
router.patch('/:id/withdraw', controller.withdraw) // req 39

export default router
