import { Router } from 'express'
import { ROLES } from '../constants/index.js'
import { ScheduleActivity } from '../models/index.js'
import { SCHEDULE_ACTIVITY_ACTIONS } from '../models/schedule-activity.model.js'
import authenticate from '../middleware/authenticate.js'
import requireRole from '../middleware/require-role.js'
import AppError from '../utils/app-error.js'
import respond from '../utils/respond.js'

const router = Router()
const VIEWERS = [ROLES.COORDINATOR, ROLES.ADMINISTRATOR]

function parseDate(value, field, endOfDay = false) {
  if (!value) return undefined
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) throw new AppError(400, `${field} must be a valid date`)
  if (endOfDay) date.setHours(23, 59, 59, 999)
  return date
}

async function findHistory(query) {
  const filter = {}
  if (query.action) {
    if (!Object.values(SCHEDULE_ACTIVITY_ACTIONS).includes(query.action)) {
      throw new AppError(400, `Unknown activity action: ${query.action}`)
    }
    filter.action = query.action
  }
  if (query.studentId) filter.student = query.studentId
  const from = parseDate(query.from, 'from')
  const to = parseDate(query.to, 'to', true)
  if (from || to) filter.occurredAt = { ...(from && { $gte: from }), ...(to && { $lte: to }) }

  const records = await ScheduleActivity.find(filter)
    .populate('student', 'fullName email studentId')
    .populate('actor', 'fullName email role')
    .populate('schedule', 'version status term')
    .sort({ occurredAt: -1 })
    .lean()
  const search = String(query.search ?? '')
    .trim()
    .toLowerCase()
  if (!search) return records
  return records.filter((record) =>
    [
      record.student?.studentId,
      record.student?.fullName,
      record.actor?.fullName,
      record.actor?.email,
    ]
      .filter(Boolean)
      .some((value) => String(value).toLowerCase().includes(search)),
  )
}

function row(record) {
  return {
    _id: record._id,
    action: record.action,
    occurredAt: record.occurredAt,
    scheduleVersion: record.scheduleVersion,
    reopeningReason: record.reopeningReason,
    student: record.student,
    staff: record.actor,
    schedule: record.schedule,
  }
}

router.get('/', authenticate, requireRole(...VIEWERS), async (req, res) => {
  const records = await findHistory(req.query)
  respond.success(res, { data: records.map(row) })
})

// Req 126/127: export the same filtered rows as CSV for report evidence.
router.get('/export', authenticate, requireRole(...VIEWERS), async (req, res) => {
  const records = await findHistory(req.query)
  const lines = [
    [
      'Student ID',
      'Action',
      'Schedule version',
      'Staff name',
      'Staff email',
      'Staff role',
      'Date',
      'Reopening reason',
    ],
    ...records.map((record) => [
      record.student?.studentId ?? '',
      record.action,
      record.scheduleVersion,
      record.actor?.fullName ?? '',
      record.actor?.email ?? '',
      record.actor?.role ?? '',
      new Date(record.occurredAt).toISOString(),
      record.reopeningReason ?? '',
    ]),
  ]
  const csv = lines
    .map((line) => line.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(','))
    .join('\n')
  res
    .status(200)
    .type('text/csv')
    .set('Content-Disposition', 'attachment; filename="schedule-activity-history.csv"')
    .send(csv)
})

export default router
