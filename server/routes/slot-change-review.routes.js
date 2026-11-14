import { Router } from 'express'
import { ROLES } from '../constants/index.js'
import * as controller from '../controllers/slot-change-review.controller.js'
import authenticate from '../middleware/authenticate.js'
import requireRole from '../middleware/require-role.js'

// Owner: Goda (reqs 47, 48). Mounted at /api/slot-change-requests in app.js, next to
// Abdelrahman's list routes (reqs 43-46); these paths don't overlap with his.
const router = Router()
const REVIEWERS = [ROLES.ADVISOR, ROLES.COORDINATOR]

router.get('/:id/review', authenticate, requireRole(...REVIEWERS), controller.getReview) // req 47
router.post('/:id/decision', authenticate, requireRole(...REVIEWERS), controller.decide) // req 48

export default router
