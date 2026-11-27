import { Router } from 'express'
import { ROLES } from '../constants/index.js'
import * as controller from '../controllers/my-slot-change-requests.controller.js'
import authenticate from '../middleware/authenticate.js'
import requireRole from '../middleware/require-role.js'

const router = Router()

router.use(authenticate, requireRole(ROLES.ADVISING_STUDENT))
router.get('/', controller.listMine)
router.post('/', controller.submit)
router.patch('/:requestId/withdraw', controller.withdraw)

export default router
