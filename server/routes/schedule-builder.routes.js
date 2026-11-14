import { Router } from 'express'
import { ROLES } from '../constants/index.js'
import authenticate from '../middleware/authenticate.js'
import requireRole from '../middleware/require-role.js'
import { list, read, save } from '../controllers/schedule-builder.controller.js'
import processingRoutes from './schedule-processing.routes.js'

// Owner: Layal, reqs 71–74.
const router = Router()
router.use(authenticate, requireRole(ROLES.ADVISOR, ROLES.COORDINATOR))
router.use(processingRoutes)
router.get('/students', list)
router.get('/students/:studentId', read)
router.put('/students/:studentId/draft', save)
export default router
