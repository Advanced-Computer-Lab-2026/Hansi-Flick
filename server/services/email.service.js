import nodemailer from 'nodemailer'
import env from '../config/env.js'
import AppError from '../utils/app-error.js'

// Owner: Arwa (password reset, req 2). Also used by Adham (req 13).
//
//   await sendEmail(user.email, 'Subject', '<p>HTML body</p>')
//
// Sends through the SMTP account in .env (for Gmail: an app password). Seeded users
// have made-up GUC addresses that may belong to real people, so in development
// every email goes to EMAIL_REDIRECT_TO (your own inbox) instead; without it, or
// without SMTP settings, emails are only printed in the server terminal.
// Throws an AppError (502) when the SMTP server refuses the email.

const configured = Boolean(env.smtp.host && env.smtp.user && env.smtp.pass)
const redirectTo = env.isDevelopment ? env.emailRedirectTo : null
const canSend = configured && (!env.isDevelopment || Boolean(redirectTo))

const transporter = canSend
  ? nodemailer.createTransport({
      host: env.smtp.host,
      port: env.smtp.port,
      secure: env.smtp.port === 465,
      auth: { user: env.smtp.user, pass: env.smtp.pass },
    })
  : null

const escapeHtml = (value) =>
  String(value).replace(
    /[&<>"]/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char],
  )

export async function sendEmail(to, subject, html) {
  if (!transporter) {
    console.log(`[email, not sent] to=${to} subject="${subject}"\n${html}`)
    return
  }
  const message = redirectTo
    ? {
        to: redirectTo,
        subject: `[for ${to}] ${subject}`,
        html: `<p><em>Development: this email was for ${escapeHtml(to)}.</em></p>${html}`,
      }
    : { to, subject, html }
  try {
    await transporter.sendMail({ from: env.emailFrom || env.smtp.user, ...message })
  } catch (error) {
    console.error('[email] sending failed:', error.message)
    throw new AppError(502, "We couldn't send the email. Please try again in a few minutes")
  }
}
