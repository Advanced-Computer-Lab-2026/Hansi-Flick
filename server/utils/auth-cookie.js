import jwt from 'jsonwebtoken'
import env from '../config/env.js'

export const AUTH_COOKIE = 'token'

const cookieOptions = {
  httpOnly: true,
  sameSite: 'lax',
  secure: !env.isDevelopment,
  path: '/',
}

// Signs a JWT for the user and sets it as the httpOnly auth cookie. Used by login
// (req 1) and the dev role switcher, so both issue identical sessions.
export function setAuthCookie(res, user) {
  const token = jwt.sign({ sub: user._id.toString(), role: user.role }, env.jwtSecret, {
    expiresIn: env.jwtExpiresIn,
  })
  const { exp } = jwt.decode(token)
  res.cookie(AUTH_COOKIE, token, { ...cookieOptions, expires: new Date(exp * 1000) })
}

// Logout (req 3).
export function clearAuthCookie(res) {
  res.clearCookie(AUTH_COOKIE, cookieOptions)
}
