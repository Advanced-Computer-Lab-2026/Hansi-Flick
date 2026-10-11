import { Router } from 'express'
import { ACCOUNT_STATUS, ROLES } from '../constants/index.js'
import { User } from '../models/index.js'
import AppError from '../utils/app-error.js'
import { setAuthCookie } from '../utils/auth-cookie.js'
import respond from '../utils/respond.js'

// Development only (app.js mounts this only when NODE_ENV=development).
// Mounted at /api/dev.
const router = Router()

// Log in as the first active seeded user of a role, without a password.
// Used by the role switcher in the top bar and by Postman.
router.post('/login-as/:role', async (req, res) => {
  const { role } = req.params
  if (!Object.values(ROLES).includes(role)) {
    throw new AppError(400, `Unknown role. Use one of: ${Object.values(ROLES).join(', ')}`)
  }

  // _id order is creation order, even for users seeded in the same millisecond.
  const user = await User.findOne({ role, accountStatus: ACCOUNT_STATUS.ACTIVE }).sort({ _id: 1 })
  if (!user) throw new AppError(404, `No active ${role} in this database. Run npm run seed`)

  setAuthCookie(res, user)
  respond.success(res, { data: user, message: `Logged in as ${user.fullName}` })
})

export default router
