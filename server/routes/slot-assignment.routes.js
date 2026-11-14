import { Router } from 'express'
import { ROLES } from '../constants/index.js'
import * as controller from '../controllers/slot-assignment.controller.js'
import authenticate from '../middleware/authenticate.js'
import requireRole from '../middleware/require-role.js'

// Owner: Goda (reqs 75-78). Mounted at /api/slot-assignments in app.js.
// Every path takes ?term= (the current term when left out).
const router = Router()
router.use(authenticate, requireRole(ROLES.ADVISOR, ROLES.COORDINATOR))

router.get('/:studentId', controller.getOverview)
router.get('/:studentId/courses/:courseId/slots', controller.getCourseSlots) // req 75

export default router
