import crypto from 'node:crypto'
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

// The product manager asked for a 1-minute code. The reset page shows a countdown
// and a "Send a new code" button, so an expired code is never a dead end.
const OTP_SECONDS = 60
const MAX_ATTEMPTS = 5
const MIN_PASSWORD_LENGTH = 8
const RESET_REQUESTED = 'If that GUC email has an account, a reset code was sent to it'

// POST /api/auth/reset-password-request (req 2)
// The same answer whether or not the email has an account, so the form can't be
// used to find out who is registered.
export async function requestPasswordReset(req, res) {
  const { email } = req.body ?? {}
  if (!email) throw new AppError(400, 'Email is required')

  const normalizedEmail = String(email).trim().toLowerCase()
  const user = await User.findOne({ email: normalizedEmail })
  if (user && user.accountStatus === ACCOUNT_STATUS.ACTIVE) {
    // A new code replaces any earlier one.
    await Otp.updateMany({ email: normalizedEmail, used: false }, { used: true })
    const otpCode = String(crypto.randomInt(100000, 1000000))
    await Otp.create({
      email: normalizedEmail,
      codeHash: await bcrypt.hash(otpCode, 10),
      expiresAt: new Date(Date.now() + OTP_SECONDS * 1000),
    })
    await sendEmail(
      user.email,
      'Your password reset code',
      `<p>Hello ${user.fullName},</p>
<p>Your code to reset your GUC scheduling password is:</p>
<p style="font-size:24px;font-weight:bold;letter-spacing:4px">${otpCode}</p>
<p>It expires in 1 minute. If you didn't ask for it, you can ignore this email.</p>`,
    )
  }
  // expiresInSeconds is sent either way, so it doesn't reveal whether the account exists.
  respond.success(res, { data: { expiresInSeconds: OTP_SECONDS }, message: RESET_REQUESTED })
}

// POST /api/auth/reset-password-verify (req 2)
export async function resetPassword(req, res) {
  const { email, code, newPassword } = req.body ?? {}
  if (!email || !code || !newPassword) {
    throw new AppError(400, 'Email, code and new password are required')
  }
  if (String(newPassword).length < MIN_PASSWORD_LENGTH) {
    throw new AppError(400, `Use a password of at least ${MIN_PASSWORD_LENGTH} characters`, [
      { field: 'newPassword', message: `At least ${MIN_PASSWORD_LENGTH} characters` },
    ])
  }

  const normalizedEmail = String(email).trim().toLowerCase()
  const otpDoc = await Otp.findOne({
    email: normalizedEmail,
    used: false,
    expiresAt: { $gt: new Date() },
  }).sort({ expiresAt: -1 })
  if (!otpDoc) throw new AppError(400, 'This code is invalid or has expired. Request a new one')
  if (otpDoc.attempts >= MAX_ATTEMPTS) {
    throw new AppError(400, 'Too many wrong codes. Request a new one')
  }

  const isMatch = await bcrypt.compare(String(code).trim(), otpDoc.codeHash)
  if (!isMatch) {
    otpDoc.attempts += 1
    await otpDoc.save()
    throw new AppError(400, 'That code is not correct', [
      { field: 'code', message: 'That code is not correct' },
    ])
  }

  // passwordChangedAt also logs out every existing session (authenticate checks it).
  await User.updateOne(
    { email: normalizedEmail },
    { $set: { passwordHash: await bcrypt.hash(newPassword, 10), passwordChangedAt: new Date() } },
  )
  otpDoc.used = true
  await otpDoc.save()

  respond.success(res, { message: 'Password changed. You can log in with your new password' })
}

// POST /api/auth/logout (req 3)
export function logout(_req, res) {
  clearAuthCookie(res)
  respond.success(res, { message: 'Logged out' })
}
