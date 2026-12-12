import env from './config/env.js'
import { connectDB } from './config/db.js'
import app from './app.js'
import { startAppointmentReminderScheduler } from './services/appointments.service.js'
import { startNotificationReminderScheduler } from './services/notification-reminders.service.js'

try {
  await connectDB()
} catch (error) {
  console.error(`Could not connect to MongoDB: ${error.message}`)
  console.error('Check MONGO_URI and MONGO_DB in .env, and that your IP is allowed in Atlas.')
  process.exit(1)
}

startNotificationReminderScheduler()
startAppointmentReminderScheduler()

app.listen(env.port, (error) => {
  if (error) {
    console.error(`Could not start the API on port ${env.port}: ${error.message}`)
    process.exit(1)
  }
  console.log(`API listening on http://localhost:${env.port} (${env.nodeEnv})`)
})
