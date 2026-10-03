import { Router } from 'express'
import authenticate from '../middleware/authenticate.js'
import respond from '../utils/respond.js'
import { login } from '../controllers/auth.controller.js'

// Owner: Arwa (req 1). Mounted at /api/auth in app.js.
const router = Router()

router.post('/login', login)

// Base branch: the client's AuthContext calls this on load to know who is logged in.
router.get('/me', authenticate, (req, res) => {
  respond.success(res, { data: req.user })
})

export default router
