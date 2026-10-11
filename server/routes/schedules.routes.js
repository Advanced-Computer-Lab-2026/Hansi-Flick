import { Router } from 'express'
import { ROLES } from '../constants/index.js'
import * as controller from '../controllers/schedules.controller.js'
import authenticate from '../middleware/authenticate.js'
import requireRole from '../middleware/require-role.js'

// Owner: Goda (reqs 31–34, 49). Mounted at /api/schedules in app.js.
const router = Router()

const STUDENTS = [ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT]
const STAFF = [ROLES.ADVISOR, ROLES.COORDINATOR, ROLES.ADMINISTRATOR]

// Reqs 31–33, 49: my schedule (?term=, default the current term).
router.get('/me', authenticate, requireRole(...STUDENTS), controller.getMine)
// Req 34: same-course groups a normal student could swap into (?term=).
router.get(
  '/me/swap-groups',
  authenticate,
  requireRole(ROLES.NORMAL_STUDENT),
  controller.getSwapGroups,
)
// Req 31: a student's schedule for staff (?term=, default the current term).
router.get('/students/:studentId', authenticate, requireRole(...STAFF), controller.getForStudent)

export default router
