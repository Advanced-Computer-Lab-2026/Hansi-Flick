import { Router } from 'express'
import authenticate from '../middleware/authenticate.js'
import respond from '../utils/respond.js'

// Owner: Arwa (reqs 1–3). Mounted at /api/auth in app.js.
const router = Router()

// Base branch: the client's AuthContext calls this on load to know who is logged in.
router.get('/me', authenticate, (req, res) => {
  respond.success(res, { data: req.user })
})

export default router
