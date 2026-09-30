import { Router } from 'express'
import authenticate from '../middleware/authenticate.js'
import requireRole from '../middleware/require-role.js'
import { ROLES } from '../constants/index.js'
import { createCourse } from '../controllers/catalogue.controller.js'

// Owner: 7amo (reqs 18–21, 128). Mounted at /api/courses in app.js.
const router = Router()
router.use(authenticate, requireRole(ROLES.ADMINISTRATOR))
router.post('/', createCourse)

export default router
