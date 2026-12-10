import cookieParser from 'cookie-parser'
import cors from 'cors'
import express from 'express'
import env from './config/env.js'
import { errorHandler, notFound } from './middleware/error-handler.js'
import advisorsRoutes from './routes/advisors.routes.js'
import authRoutes from './routes/auth.routes.js'
import catalogueRoutes from './routes/catalogue.routes.js'
import devRoutes from './routes/dev.routes.js'
import financialRecordsRoutes from './routes/financial-records.routes.js'
import extraHoursPaymentsRoutes from './routes/extra-hours-payments.routes.js'
import extraHoursRequestsRoutes from './routes/extra-hours-requests.routes.js'
import appointmentsRoutes from './routes/appointments.routes.js'
import makeUpSessionsRoutes from './routes/make-up-sessions.routes.js'
import notificationsRoutes from './routes/notifications.routes.js'
import mySlotChangeRequestsRoutes from './routes/my-slot-change-requests.routes.js'
import slotChangeRequestsRoutes from './routes/slot-change-requests.routes.js'
import pendingWorkRoutes from './routes/pending-work.routes.js'
import activityHistoryRoutes from './routes/activity-history.routes.js'
import offeringsRoutes from './routes/offerings.routes.js'
import profileRoutes from './routes/profile.routes.js'
import schedulesRoutes from './routes/schedules.routes.js'
import scheduleBuilderRoutes from './routes/schedule-builder.routes.js'
import slotChangeReviewRoutes from './routes/slot-change-review.routes.js'
import slotAssignmentRoutes from './routes/slot-assignment.routes.js'
import swapRequestsRoutes from './routes/swap-requests.routes.js'
import electivesRoutes from './routes/electives.routes.js'
import studentSelfRoutes from './routes/student-self.routes.js'
import studentWorkspaceRoutes from './routes/student-workspace.routes.js'
import studentsRoutes from './routes/students.routes.js'
import templatesRoutes from './routes/templates.routes.js'
import termsRoutes from './routes/terms.routes.js'
import graduationPlansRoutes from './routes/graduation-plans.routes.js'
import exitExamsRoutes from './routes/exit-exams.routes.js'
import calendarSyncRoutes from './routes/calendar-sync.routes.js'
import respond from './utils/respond.js'

const app = express()

app.use(express.json())
app.use(cookieParser())
// The Vite proxy makes the client same-origin in development; CORS covers
// anything calling the API directly from the client URL.
app.use(cors({ origin: env.clientUrl, credentials: true }))

app.get('/api/health', (_req, res) => {
  respond.success(res, { data: { status: 'ok' }, message: 'Server is running' })
})

app.use('/api/graduation-plans', graduationPlansRoutes)
app.use('/api/exit-exams', exitExamsRoutes)
app.use('/api/auth', authRoutes)
app.use('/api/profile', profileRoutes)
app.use('/api/notifications', notificationsRoutes)
app.use('/api/my-slot-change-requests', mySlotChangeRequestsRoutes)
app.use('/api/slot-change-requests', slotChangeRequestsRoutes)
app.use('/api/pending-work', pendingWorkRoutes)
app.use('/api/activity-history', activityHistoryRoutes)
app.use('/api/students', studentsRoutes)
app.use('/api/students', studentWorkspaceRoutes)
app.use('/api/advisors', advisorsRoutes)
app.use('/api/me', studentSelfRoutes)
app.use('/api/financial-records', financialRecordsRoutes)
app.use('/api/terms', termsRoutes)
app.use('/api/courses', catalogueRoutes)
app.use('/api/course-offerings', offeringsRoutes)
app.use('/api/schedule-templates', templatesRoutes)
app.use('/api/schedules', schedulesRoutes)
app.use('/api/schedule-builder', scheduleBuilderRoutes)
app.use('/api/swap-requests', swapRequestsRoutes)
app.use('/api/slot-assignments', slotAssignmentRoutes)
app.use('/api/calendar-sync', calendarSyncRoutes)
app.use('/api/slot-change-requests', slotChangeReviewRoutes)
app.use('/api/electives', electivesRoutes)
app.use('/api/extra-hours-payments', extraHoursPaymentsRoutes)
app.use('/api/extra-hours-requests', extraHoursRequestsRoutes)
app.use('/api/appointments', appointmentsRoutes)
app.use('/api/make-up-sessions', makeUpSessionsRoutes)

if (env.isDevelopment) {
  app.use('/api/dev', devRoutes)
}

app.use('/api', notFound)
app.use(errorHandler)

export default app
