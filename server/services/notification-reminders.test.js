import assert from 'node:assert/strict'
import test from 'node:test'
import {
  ACADEMIC_STANDING,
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
  isProbationWarningDue,
  runProbationWarningSweep,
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

test('probation warnings require two consecutive probation semesters', () => {
  const student = {
    role: ROLES.ADVISING_STUDENT,
    academicStanding: ACADEMIC_STANDING.PROBATION,
    consecutiveProbationSemesters: 2,
  }

  assert.equal(isProbationWarningDue(student), true)
  assert.equal(isProbationWarningDue({ ...student, consecutiveProbationSemesters: 1 }), false)
  assert.equal(
    isProbationWarningDue({ ...student, academicStanding: ACADEMIC_STANDING.GOOD }),
    false,
  )
  assert.equal(isProbationWarningDue({ ...student, role: ROLES.NORMAL_STUDENT }), false)
})

test('probation sweep emails eligible active students and records one warning', async (t) => {
  const student = {
    _id: 'probation-student',
    email: 'student@example.edu',
    fullName: 'Student <One>',
    role: ROLES.ADVISING_STUDENT,
    academicStanding: ACADEMIC_STANDING.PROBATION,
    consecutiveProbationSemesters: 2,
    currentSemester: 4,
  }
  const sentEmails = []
  const notifications = []
  const filters = []

  t.mock.method(User, 'find', (filter) => {
    filters.push(filter)
    return queryResult([student])
  })
  t.mock.method(Notification, 'exists', async () => false)
  t.mock.method(Notification, 'create', async ([notification]) => {
    notifications.push(notification)
    return [notification]
  })

  await runProbationWarningSweep(async (...args) => sentEmails.push(args))

  assert.deepEqual(filters, [
    {
      role: ROLES.ADVISING_STUDENT,
      accountStatus: ACCOUNT_STATUS.ACTIVE,
      academicStanding: ACADEMIC_STANDING.PROBATION,
      consecutiveProbationSemesters: { $gte: 2 },
    },
  ])
  assert.equal(sentEmails.length, 1)
  assert.equal(sentEmails[0][0], student.email)
  assert.equal(sentEmails[0][1], 'Academic standing warning')
  assert.match(sentEmails[0][2], /Student &lt;One&gt;/)
  assert.equal(notifications.length, 1)
  assert.equal(notifications[0].title, 'Probation warning')
  assert.equal(notifications[0].link, '/academic-record?probation-warning=3')
  assert.match(notifications[0].message, /following semester/)
})

test('probation warning sweep does not resend a warning already recorded', async (t) => {
  const student = {
    _id: 'probation-student-existing',
    email: 'student@example.edu',
    fullName: 'Student',
    role: ROLES.ADVISING_STUDENT,
    academicStanding: ACADEMIC_STANDING.PROBATION,
    consecutiveProbationSemesters: 2,
    currentSemester: 4,
  }
  let emailCount = 0

  t.mock.method(User, 'find', () => queryResult([student]))
  t.mock.method(Notification, 'exists', async () => true)

  await runProbationWarningSweep(async () => {
    emailCount += 1
  })

  assert.equal(emailCount, 0)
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
