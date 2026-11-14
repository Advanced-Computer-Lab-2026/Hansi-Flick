import { Router } from 'express'
import authenticate from '../middleware/authenticate.js'
import requireRole from '../middleware/require-role.js'
import { ROLES } from '../constants/index.js'
import * as controller from '../controllers/graduation-plans.controller.js'
const router = Router()
router.use((req, _res, next) => {
  req.body ??= {}
  next()
})
const staff = requireRole(ROLES.ADVISOR, ROLES.COORDINATOR)
const advisor = requireRole(ROLES.ADVISOR)
const coordinator = requireRole(ROLES.COORDINATOR)
router.use(authenticate, requireRole(ROLES.ADVISOR, ROLES.COORDINATOR, ROLES.ADVISING_STUDENT))
router.get('/options', staff, controller.options)
router.get('/context/:studentId', staff, controller.context)
router.get('/', controller.list)
router.post('/', advisor, controller.create)
router.get('/:id', controller.get)
router.patch('/:id', advisor, controller.update)
router.delete('/:id', advisor, controller.remove)
router.post('/:id/submit', advisor, controller.submit)
router.post('/:id/decision', coordinator, controller.decide)
export default router
