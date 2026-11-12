import { Router } from 'express'
import { ROLES } from '../constants/index.js'
import authenticate from '../middleware/authenticate.js'
import requireRole from '../middleware/require-role.js'
import { read, save } from '../controllers/schedule-builder.controller.js'

// Owner: Layal, reqs 71–74. Mutations fail closed until policy integration.
const router = Router()
router.use(authenticate, requireRole(ROLES.ADVISOR, ROLES.COORDINATOR))
router.get('/students/:studentId', read)
router.put('/students/:studentId/draft', save)
export default router
