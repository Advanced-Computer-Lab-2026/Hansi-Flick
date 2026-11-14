import { Router } from 'express'
import { ROLES } from '../constants/index.js'
import authenticate from '../middleware/authenticate.js'
import requireRole from '../middleware/require-role.js'
import * as controller from '../controllers/offerings.controller.js'

// Owner: Layal (reqs 22–27). Mounted at /api/course-offerings.
const router = Router()
router.use(authenticate, requireRole(ROLES.ADMINISTRATOR))
router.get('/', controller.list)
router.post('/', controller.create)
router.post('/duplicate', controller.duplicate)
router.get('/:id', controller.getOne)
router.patch('/:id', controller.update)
router.delete('/:id', controller.remove)
router.patch('/:id/publication', controller.publish)
router.post('/:id/groups', controller.createGroup)
router.patch('/:id/groups/:groupId', controller.updateGroup)
router.delete('/:id/groups/:groupId', controller.removeGroup)
export default router
