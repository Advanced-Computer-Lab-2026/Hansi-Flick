import path from 'node:path'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'

// The single .env file lives in the repo root, shared with the client.
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
dotenv.config({ path: path.join(rootDir, '.env'), quiet: true })

const env = {
  port: Number(process.env.PORT) || 5001,
  nodeEnv: process.env.NODE_ENV || 'development',
  clientUrl: process.env.CLIENT_URL || 'http://localhost:5173',
  mongoUri: process.env.MONGO_URI,
  mongoDb: process.env.MONGO_DB,
  jwtSecret: process.env.JWT_SECRET,
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '1d',
  smtp: {
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT) || 587,
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
  emailFrom: process.env.EMAIL_FROM,
  // Req 116: Google Calendar OAuth client. Optional; without it the page says sync is
  // not set up. The redirect URI must be registered on the Google OAuth client.
  google: {
    clientId: process.env.GOOGLE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    redirectUri:
      process.env.GOOGLE_REDIRECT_URI ||
      `http://localhost:${Number(process.env.PORT) || 5001}/api/calendar-sync/google/callback`,
  },
  // Development only: send every email to this inbox instead (see email.service.js).
  emailRedirectTo: process.env.EMAIL_REDIRECT_TO,
  isDevelopment: (process.env.NODE_ENV || 'development') === 'development',
}

// Fail at startup with a clear message instead of a confusing error later.
const missing = ['MONGO_URI', 'MONGO_DB', 'JWT_SECRET'].filter((name) => !process.env[name])
if (missing.length) {
  console.error(`Missing in .env: ${missing.join(', ')}. Copy .env.example to .env and fill it in.`)
  process.exit(1)
}

export default env
