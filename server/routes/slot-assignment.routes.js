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
// Sprint 3 feature 4: preference-aware auto-scheduler
router.get('/:studentId/auto-options', controller.autoOptions)
router.post('/:studentId/auto-assign', controller.autoAssign)
router.delete('/:studentId/slots', controller.clear) // clear every assigned slot
router.get('/:studentId/courses/:courseId/slots', controller.getCourseSlots) // req 75
router.post('/:studentId/courses/:courseId/slots', controller.assign) // req 76
router.patch('/:studentId/courses/:courseId/slots/:slotId', controller.change) // req 77
router.delete('/:studentId/courses/:courseId/slots/:slotId', controller.remove) // req 78

export default router
