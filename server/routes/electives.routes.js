import { Router } from 'express'
import { ROLES } from '../constants/index.js'
import * as controller from '../controllers/electives.controller.js'
import authenticate from '../middleware/authenticate.js'
import requireRole from '../middleware/require-role.js'

// Owner: Goda. Mounted at /api/electives in app.js.
const router = Router()

// Normal students in semesters 9-10: the electives open to them and their ranking.
router.get('/me', authenticate, requireRole(ROLES.NORMAL_STUDENT), controller.getMine)
router.put('/me', authenticate, requireRole(ROLES.NORMAL_STUDENT), controller.saveMine)
// Coordinator: who ranked what, and the assignment (by GPA, then name).
router.get('/overview', authenticate, requireRole(ROLES.COORDINATOR), controller.getOverview)
router.post('/assign', authenticate, requireRole(ROLES.COORDINATOR), controller.assign)

export default router
