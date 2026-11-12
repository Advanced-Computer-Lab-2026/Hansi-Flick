import { Router } from 'express'
import authenticate from '../middleware/authenticate.js'
import requireRole from '../middleware/require-role.js'
import { ROLES } from '../constants/index.js'
import respond from '../utils/respond.js'

// Shared registration scaffold. No workflow data is exposed before its feature lands.
const router = Router()
router.use(authenticate, requireRole(ROLES.ADVISOR, ROLES.COORDINATOR, ROLES.ADVISING_STUDENT))
router.use((_req, res) => respond.error(res, { status: 501, message: 'This feature is awaiting its implementation branch' }))
export default router
