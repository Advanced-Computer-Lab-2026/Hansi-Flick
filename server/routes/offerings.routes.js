import { Router } from 'express'
import { ROLES } from '../constants/index.js'
import authenticate from '../middleware/authenticate.js'
import requireRole from '../middleware/require-role.js'
import * as controller from '../controllers/offerings.controller.js'

// Owner: Layal (reqs 22, 23, 25–27). Mounted at /api/course-offerings.
const router = Router()
router.use(authenticate, requireRole(ROLES.ADMINISTRATOR))
router.post('/', controller.create)
export default router
