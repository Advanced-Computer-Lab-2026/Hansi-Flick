import { Router } from 'express'
import { ROLES } from '../constants/index.js'
import * as controller from '../controllers/calendar-sync.controller.js'
import authenticate from '../middleware/authenticate.js'
import requireRole from '../middleware/require-role.js'

// Owner: Goda (req 116). Mounted at /api/calendar-sync in app.js.
const router = Router()
const students = [authenticate, requireRole(ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT)]

// Google's redirect after sign-in. It checks the session itself and always
// redirects back to the page, so it has no auth middleware.
router.get('/google/callback', controller.callback)

router.get('/', ...students, controller.getStatus)
router.get('/google/connect', ...students, controller.connect)
router.post('/sync', ...students, controller.sync)
router.delete('/', ...students, controller.disconnect)

export default router
