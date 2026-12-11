import { Router } from 'express'
import { ROLES } from '../constants/index.js'
import * as controller from '../controllers/appointments.controller.js'
import authenticate from '../middleware/authenticate.js'
import requireRole from '../middleware/require-role.js'

// Owner: Goda (Sprint 3, feature 3). Mounted at /api/appointments in app.js.
const { ADVISOR, ADVISING_STUDENT } = ROLES
const router = Router()
router.use(authenticate)

// Advisor: weekly meeting times
router.get('/availability', requireRole(ADVISOR), controller.getAvailability)
router.put('/availability', requireRole(ADVISOR), controller.saveAvailability)

// Advising student: their advisor's open times, and booking one
router.get('/times', requireRole(ADVISING_STUDENT), controller.listTimes)
router.post('/', requireRole(ADVISING_STUDENT), controller.book)

// Both: list (Advisor: ?student= for one student's history) and cancel
router.get('/', requireRole(ADVISOR, ADVISING_STUDENT), controller.list)
router.post('/:id/cancel', requireRole(ADVISOR, ADVISING_STUDENT), controller.cancel)

// Advisor: notes and action items after the meeting (and editing them later);
// student: tick items off
router.post('/:id/complete', requireRole(ADVISOR), controller.complete)
router.put('/:id/notes', requireRole(ADVISOR), controller.editNotes)
router.patch('/:id/action-items/:itemId', requireRole(ADVISING_STUDENT), controller.setActionItem)

export default router
