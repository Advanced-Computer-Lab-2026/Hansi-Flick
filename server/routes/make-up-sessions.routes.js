import { Router } from 'express'
import { ROLES } from '../constants/index.js'
import * as controller from '../controllers/make-up-sessions.controller.js'
import authenticate from '../middleware/authenticate.js'
import requireRole from '../middleware/require-role.js'

// Owner: Layal (Sprint 3, feature 2). Mounted at /api/make-up-sessions in app.js.
const { COORDINATOR, NORMAL_STUDENT, ADVISING_STUDENT } = ROLES
const router = Router()
router.use(authenticate)

// Coordinator: plan (groups, free times for a group, free rooms for a time)
router.get('/groups', requireRole(COORDINATOR), controller.listGroups)
router.get('/free-times', requireRole(COORDINATOR), controller.freeTimes)
router.get('/free-rooms', requireRole(COORDINATOR), controller.freeRooms)

// Coordinator: book and cancel
router.post('/', requireRole(COORDINATOR), controller.book)
router.post('/:id/cancel', requireRole(COORDINATOR), controller.cancel)

// Coordinator: every session of the term; students: their own groups' sessions
router.get('/', requireRole(COORDINATOR, NORMAL_STUDENT, ADVISING_STUDENT), controller.list)

export default router
