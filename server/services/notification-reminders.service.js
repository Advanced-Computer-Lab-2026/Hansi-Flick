import {
  ACCOUNT_STATUS,
  NOTIFICATION_TYPES,
  ROLES,
  SCHEDULE_STATUS,
  SEASON_LABELS,
} from '../constants/index.js'
import { Notification, StudentSchedule, Term, User } from '../models/index.js'
import { notify } from './notification.service.js'

const DAY_MS = 24 * 60 * 60 * 1000
const REMINDER_LEAD_DAYS = 7
const REMINDER_CHECK_INTERVAL_MS = 60 * 60 * 1000
const REMINDER_SCHEDULER_INTERVAL_MS = 60 * 60 * 1000
const OPEN_SCHEDULE_STATUSES = [SCHEDULE_STATUS.DRAFT, SCHEDULE_STATUS.READY_FOR_STUDENT_REVIEW]
const checkedAt = new Map()
const inFlight = new Map()

export function isAdvisingDeadlineReminderDue(deadline, now = new Date()) {
  const deadlineTime = new Date(deadline).getTime()
  const nowTime = now.getTime()
  return deadlineTime > nowTime && deadlineTime <= nowTime + REMINDER_LEAD_DAYS * DAY_MS
}

export function isOpenAdvisingSchedule(schedule) {
  return OPEN_SCHEDULE_STATUSES.includes(schedule.status)
}

const formatDeadline = (deadline) =>
  new Date(deadline).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Africa/Cairo',
  })

async function createReminderIfMissing(recipient, student, term) {
  const link = `/students/${student._id}?term=${term._id}`
  const exists = await Notification.exists({
    user: recipient._id,
    type: NOTIFICATION_TYPES.DEADLINE_REMINDER,
    link,
  })
  if (exists) return

  await notify(
    recipient,
    NOTIFICATION_TYPES.DEADLINE_REMINDER,
    `The advising deadline for ${SEASON_LABELS[term.season]} ${term.academicYear} is ${formatDeadline(term.advisingDeadline)}. ${student.fullName}'s schedule is still open.`,
    { link },
  )
}

async function createRemindersFor(user, now) {
  if (
    ![ROLES.ADVISOR, ROLES.COORDINATOR].includes(user.role) ||
    (user.role === ROLES.ADVISOR && user.inAdvisingSystem === false)
  ) {
    return
  }

  const reminderLimit = new Date(now.getTime() + REMINDER_LEAD_DAYS * DAY_MS)
  const terms = await Term.find({
    advisingDeadline: { $gt: now, $lte: reminderLimit },
  })
    .select('academicYear season advisingDeadline')
    .lean()
  if (terms.length === 0) return

  const schedules = await StudentSchedule.find({
    term: { $in: terms.map((term) => term._id) },
    status: { $in: OPEN_SCHEDULE_STATUSES },
  })
    .populate('student', 'fullName role assignedAdvisor')
    .lean()

  const termById = new Map(terms.map((term) => [String(term._id), term]))
  const coordinators =
    user.role === ROLES.COORDINATOR
      ? await User.find({
          role: ROLES.COORDINATOR,
          accountStatus: ACCOUNT_STATUS.ACTIVE,
        })
          .select('_id')
          .lean()
      : []

  for (const schedule of schedules) {
    const student = schedule.student
    const term = termById.get(String(schedule.term))
    if (
      !isOpenAdvisingSchedule(schedule) ||
      !student ||
      student.role !== ROLES.ADVISING_STUDENT ||
      !student.assignedAdvisor ||
      !term ||
      !isAdvisingDeadlineReminderDue(term.advisingDeadline, now)
    ) {
      continue
    }

    if (user.role === ROLES.ADVISOR) {
      if (String(student.assignedAdvisor) === String(user._id)) {
        await createReminderIfMissing(user, student, term)
      }
      continue
    }

    for (const coordinator of coordinators) {
      await createReminderIfMissing(coordinator, student, term)
    }
  }
}

export async function ensureAdvisingDeadlineReminders(user, now = new Date()) {
  const userId = String(user._id)
  const previousCheck = checkedAt.get(userId)
  const deadlineCheckIsRecent =
    previousCheck && now.getTime() - previousCheck < REMINDER_CHECK_INTERVAL_MS

  const pending = inFlight.get(userId)
  if (pending) return pending

  const check = (async () => {
    if (!deadlineCheckIsRecent) await createRemindersFor(user, now)
  })()
  inFlight.set(userId, check)
  try {
    await check
    if (!deadlineCheckIsRecent) checkedAt.set(userId, now.getTime())
  } finally {
    inFlight.delete(userId)
  }
}

export async function runAdvisingDeadlineReminderSweep(now = new Date()) {
  const recipients = await User.find({
    role: { $in: [ROLES.ADVISOR, ROLES.COORDINATOR] },
    accountStatus: ACCOUNT_STATUS.ACTIVE,
  })
    .select('_id role inAdvisingSystem')
    .lean()

  const advisors = recipients.filter(
    (user) => user.role === ROLES.ADVISOR && user.inAdvisingSystem !== false,
  )
  const coordinator = recipients.find((user) => user.role === ROLES.COORDINATOR)

  await Promise.all(
    [...advisors, ...(coordinator ? [coordinator] : [])].map((user) =>
      ensureAdvisingDeadlineReminders(user, now),
    ),
  )
}

export function startAdvisingDeadlineReminderScheduler() {
  const run = async () => {
    try {
      await runAdvisingDeadlineReminderSweep()
    } catch (error) {
      console.error('Could not generate advising deadline reminders:', error)
    }
  }

  void run()
  const interval = setInterval(run, REMINDER_SCHEDULER_INTERVAL_MS)
  interval.unref()
  return interval
}
