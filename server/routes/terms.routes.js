import { Router } from 'express'
import { ROLES } from '../constants/index.js'
import { createTerm, getTerm, listTerms, updateTerm } from '../controllers/terms.controller.js'
import authenticate from '../middleware/authenticate.js'
import requireRole from '../middleware/require-role.js'

// Owner: Layal (reqs 16, 17). Mounted at /api/terms in app.js.
const router = Router()

router.use(authenticate, requireRole(ROLES.ADMINISTRATOR))
router.get('/', listTerms)
router.post('/', createTerm)
router.get('/:id', getTerm)
router.patch('/:id', updateTerm)

export default router
