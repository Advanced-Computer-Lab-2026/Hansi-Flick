import bcrypt from 'bcryptjs'
import { User } from '../models/index.js'
import Otp from '../models/otp.model.js'
import { ACCOUNT_STATUS } from '../constants/index.js'
import { setAuthCookie, clearAuthCookie } from '../utils/auth-cookie.js'
import { sendEmail } from '../services/email.service.js'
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

// POST /api/auth/reset-password-request
export async function requestPasswordReset(req, res) {
  const { email } = req.body
  if (!email) throw new AppError(400, 'Email is required')

  const normalizedEmail = String(email).trim().toLowerCase()
  const user = await User.findOne({ email: normalizedEmail })
  if (!user) throw new AppError(404, 'User not found')

  const otpCode = Math.floor(100000 + Math.random() * 900000).toString()
  const codeHash = await bcrypt.hash(otpCode, 10)

  await Otp.create({
    email: normalizedEmail,
    codeHash,
    expiresAt: new Date(Date.now() + 15 * 60 * 1000), // 15 min expiry
  })

  await sendEmail(user.email, 'Password Reset OTP', `Your OTP is: ${otpCode}`)
  respond.success(res, { message: 'OTP sent to your email' })
}

// POST /api/auth/reset-password-verify
export async function resetPassword(req, res) {
  const { email, code, newPassword } = req.body
  if (!email || !code || !newPassword) throw new AppError(400, 'Email, OTP, and new password are required')

  const normalizedEmail = String(email).trim().toLowerCase()
  const otpDoc = await Otp.findOne({ email: normalizedEmail, used: false }).sort({ expiresAt: -1 })
  if (!otpDoc) throw new AppError(400, 'Invalid or expired OTP')

  if (otpDoc.attempts >= 5) {
    throw new AppError(400, 'Too many failed attempts. Request a new OTP')
  }

  const isMatch = await bcrypt.compare(code, otpDoc.codeHash)
  if (!isMatch) {
    otpDoc.attempts += 1
    await otpDoc.save()
    throw new AppError(400, 'Invalid OTP')
  }

  const newPasswordHash = await bcrypt.hash(newPassword, 10)
  await User.updateOne(
    { email: normalizedEmail },
    {
      $set: {
        passwordHash: newPasswordHash,
        passwordChangedAt: new Date(),
      },
    }
  )

  otpDoc.used = true
  await otpDoc.save()

  respond.success(res, { message: 'Password reset successfully' })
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
