import assert from 'node:assert/strict'
import test from 'node:test'
import {
  ACCOUNT_STATUS,
  NOTIFICATION_TYPES,
  ROLES,
  SCHEDULE_STATUS,
  SEASONS,
} from '../constants/index.js'
import { Notification, StudentSchedule, Term, User } from '../models/index.js'
import {
  ensureAdvisingDeadlineReminders,
  isAdvisingDeadlineReminderDue,
  isOpenAdvisingSchedule,
  runAdvisingDeadlineReminderSweep,
} from './notification-reminders.service.js'

const queryResult = (result) => ({
  select() {
    return this
  },
  populate() {
    return this
  },
  async lean() {
    return result
  },
})

test('deadline reminders are limited to the seven days before the deadline', () => {
  const now = new Date('2026-11-12T12:00:00Z')

  assert.equal(isAdvisingDeadlineReminderDue(new Date('2026-11-12T12:00:00Z'), now), false)
  assert.equal(isAdvisingDeadlineReminderDue(new Date('2026-11-19T12:00:00Z'), now), true)
  assert.equal(isAdvisingDeadlineReminderDue(new Date('2026-11-19T12:00:01Z'), now), false)
})

test('only draft and student-review schedules are open for reminders', () => {
  assert.equal(isOpenAdvisingSchedule({ status: SCHEDULE_STATUS.DRAFT }), true)
  assert.equal(isOpenAdvisingSchedule({ status: SCHEDULE_STATUS.READY_FOR_STUDENT_REVIEW }), true)
  assert.equal(isOpenAdvisingSchedule({ status: SCHEDULE_STATUS.PROCESSED }), false)
})

test('an advisor only receives a reminder for their own assigned open schedule', async (t) => {
  const now = new Date('2026-11-12T12:00:00Z')
  const advisorId = 'advisor-reminder-test'
  const term = {
    _id: 'term-reminder-test',
    academicYear: '2026/2027',
    season: SEASONS.WINTER,
    advisingDeadline: new Date('2026-11-16T12:00:00Z'),
  }
  const schedules = [
    {
      term: term._id,
      status: SCHEDULE_STATUS.DRAFT,
      student: {
        _id: 'assigned-student',
        fullName: 'Assigned student',
        role: ROLES.ADVISING_STUDENT,
        assignedAdvisor: advisorId,
      },
    },
    {
      term: term._id,
      status: SCHEDULE_STATUS.READY_FOR_STUDENT_REVIEW,
      student: {
        _id: 'other-student',
        fullName: 'Other student',
        role: ROLES.ADVISING_STUDENT,
        assignedAdvisor: 'other-advisor',
      },
    },
    {
      term: term._id,
      status: SCHEDULE_STATUS.PROCESSED,
      student: {
        _id: 'processed-student',
        fullName: 'Processed student',
        role: ROLES.ADVISING_STUDENT,
        assignedAdvisor: advisorId,
      },
    },
  ]
  const created = []

  t.mock.method(Term, 'find', () => queryResult([term]))
  t.mock.method(StudentSchedule, 'find', () => queryResult(schedules))
  t.mock.method(Notification, 'exists', async () => false)
  t.mock.method(Notification, 'create', async ([notification]) => {
    created.push(notification)
    return [notification]
  })

  await ensureAdvisingDeadlineReminders(
    { _id: advisorId, role: ROLES.ADVISOR, inAdvisingSystem: true },
    now,
  )

  assert.equal(created.length, 1)
  assert.equal(created[0].user, advisorId)
  assert.equal(created[0].type, NOTIFICATION_TYPES.DEADLINE_REMINDER)
  assert.equal(created[0].link, `/students/assigned-student?term=${term._id}`)
})

test('deadline reminder sweep checks active advisors and coordinators', async (t) => {
  const recipients = [
    { _id: 'advisor-sweep', role: ROLES.ADVISOR, inAdvisingSystem: true },
    { _id: 'coordinator-sweep', role: ROLES.COORDINATOR },
  ]
  const userFilters = []

  t.mock.method(User, 'find', (filter) => {
    userFilters.push(filter)
    return queryResult(recipients)
  })
  t.mock.method(Term, 'find', () => queryResult([]))

  await runAdvisingDeadlineReminderSweep(new Date('2026-11-12T12:00:00Z'))

  assert.deepEqual(userFilters, [
    {
      role: { $in: [ROLES.ADVISOR, ROLES.COORDINATOR] },
      accountStatus: ACCOUNT_STATUS.ACTIVE,
    },
  ])
})
