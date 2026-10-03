import { Router } from 'express'
import { ROLES } from '../constants/index.js'
import * as controller from '../controllers/templates.controller.js'
import authenticate from '../middleware/authenticate.js'
import requireRole from '../middleware/require-role.js'

// Owner: Goda (reqs 28–30). Mounted at /api/schedule-templates in app.js.
const router = Router()

router.use(authenticate, requireRole(ROLES.COORDINATOR))

// Terms for the picker and the current term.
router.get('/options', controller.getOptions)
// Published offerings (with slots) a group may use: ?term=&major=&semester=
router.get('/offerings', controller.getOfferings)
// Templates in a term, with their student counts: ?term=
router.get('/', controller.list)
// Req 28: create a template for a major, semester and study group.
router.post('/', controller.create)
// One template and the students in its group.
router.get('/:id', controller.getOne)
// Req 29: update a template (students in the group follow it).
router.put('/:id', controller.update)
// Req 30: normal students who can join this group, and assigning or moving them.
router.get('/:id/students/assignable', controller.getAssignableStudents)
router.post('/:id/students', controller.assignStudents)

export default router
