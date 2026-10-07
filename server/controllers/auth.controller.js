import bcrypt from 'bcryptjs'
import { User } from '../models/index.js'
import { ACCOUNT_STATUS } from '../constants/index.js'
import { setAuthCookie, clearAuthCookie } from '../utils/auth-cookie.js'
import respond from '../utils/respond.js'
import AppError from '../utils/app-error.js'

// POST /api/auth/login
export async function login(req, res) {
  const { email, password } = req.body
  if (!email || !password) throw new AppError(400, 'Email and password are required')

  const normalizedEmail = String(email).trim().toLowerCase()
  const user = await User.findOne({ email: normalizedEmail }).select('+passwordHash')
  if (!user) throw new AppError(401, 'Invalid email or password')

  if (user.accountStatus !== ACCOUNT_STATUS.ACTIVE) {
    throw new AppError(403, 'This account is deactivated')
  }

  const isMatch = await bcrypt.compare(password, user.passwordHash)
  if (!isMatch) throw new AppError(401, 'Invalid email or password')

  setAuthCookie(res, user)
  respond.success(res, { data: user })
}

// POST /api/auth/logout
export async function logout(req, res) {
  try {
    clearAuthCookie(res)
    respond.success(res, { message: 'Logged out successfully' })
  } catch (err) {
    respond.success(res, { message: 'Logged out successfully' })
  }
}
