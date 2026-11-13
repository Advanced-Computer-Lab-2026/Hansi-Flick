import { Router } from 'express'
import authenticate from '../middleware/authenticate.js'
import requireRole from '../middleware/require-role.js'
import { ROLES } from '../constants/index.js'
import * as controller from '../controllers/exit-exams.controller.js'
const router = Router()
router.use((req, _res, next) => {
  req.body ??= {}
  next()
})
router.use(authenticate, requireRole(ROLES.ADVISOR, ROLES.COORDINATOR, ROLES.ADVISING_STUDENT))
router.get('/', controller.list)
router.get('/:id', controller.get)
router.post('/', requireRole(ROLES.ADVISOR), controller.create)
router.post('/:id/decision', requireRole(ROLES.COORDINATOR), controller.decide)
export default router
