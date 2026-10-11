import jwt from 'jsonwebtoken'
import env from '../config/env.js'
import { ACCOUNT_STATUS } from '../constants/index.js'
import { User } from '../models/index.js'
import AppError from '../utils/app-error.js'
import { AUTH_COOKIE } from '../utils/auth-cookie.js'

// Requires a logged-in, active user and puts them on req.user.
//   router.get('/', authenticate, requireRole(ROLES.ADMINISTRATOR), listTerms)
export default async function authenticate(req, _res, next) {
  const token = req.cookies?.[AUTH_COOKIE]
  if (!token) throw new AppError(401, 'Please log in to continue')

  let payload
  try {
    payload = jwt.verify(token, env.jwtSecret)
  } catch {
    throw new AppError(401, 'Your session has expired. Please log in again')
  }

  const user = await User.findById(payload.sub)
  if (!user) throw new AppError(401, 'Please log in to continue')

  // Deactivation takes effect immediately, not when the token expires (req 10).
  if (user.accountStatus !== ACCOUNT_STATUS.ACTIVE) {
    throw new AppError(403, 'This account is deactivated')
  }

  // Sessions from before a password reset stop working (req 2).
  if (user.passwordChangedAt && payload.iat < Math.floor(user.passwordChangedAt / 1000)) {
    throw new AppError(401, 'Your password was changed. Please log in again')
  }

  req.user = user
  next()
}
