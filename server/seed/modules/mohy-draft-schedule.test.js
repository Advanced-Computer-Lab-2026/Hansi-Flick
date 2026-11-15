import assert from 'node:assert/strict'
import { afterEach, mock, test } from 'node:test'
import mongoose from 'mongoose'
import { ACCOUNT_STATUS, ROLES, SCHEDULE_STATUS } from '../../constants/index.js'
import { Preference, StudentSchedule, Term, User } from '../../models/index.js'
import seedDraftScheduleFixtures, {
  REQ62_ADVISOR_EMAIL,
  REQ62_COORDINATOR_EMAIL,
  REQ62_OTHER_ADVISOR_EMAIL,
  REQ62_PRIORITIES,
  REQ62_STUDENTS,
  req62Email,
  req62Name,
} from './mohy-draft-schedule.js'

// Req 62 (Mohy). No database: every fixture document is validated by the real schema.
afterEach(() => mock.restoreAll())

function stubDatabase() {
  const id = () => new mongoose.Types.ObjectId()
  const staff = {
    [REQ62_ADVISOR_EMAIL]: { _id: id(), role: ROLES.ADVISOR },
    [REQ62_OTHER_ADVISOR_EMAIL]: { _id: id(), role: ROLES.ADVISOR },
    [REQ62_COORDINATOR_EMAIL]: { _id: id(), role: ROLES.COORDINATOR },
  }
  const term = { _id: id() }
  const db = { users: new Map(), schedules: [], preferences: [] }
  mock.method(Term, 'findCurrent', async () => term)
  mock.method(User, 'findOne', async ({ email, role }) => {
    if (staff[email]) return role && role !== staff[email].role ? null : staff[email]
    return db.users.get(email) ?? null
  })
  mock.method(User, 'create', async (doc) => {
    const user = new User(doc)
    await user.validate()
    db.users.set(doc.email, user)
    return user
  })
  const matches = (list, filter) =>
    list.some(
      (doc) =>
        String(doc.student) === String(filter.student) && String(doc.term) === String(filter.term),
    )
  mock.method(StudentSchedule, 'exists', async (filter) => matches(db.schedules, filter))
  mock.method(StudentSchedule, 'create', async (doc) => {
    const schedule = new StudentSchedule(doc)
    await schedule.validate()
    db.schedules.push(schedule)
    return schedule
  })
  mock.method(Preference, 'exists', async (filter) => matches(db.preferences, filter))
  mock.method(Preference, 'create', async (doc) => {
    const preference = new Preference(doc)
    await preference.validate()
    db.preferences.push(preference)
    return preference
  })
  return { db, staff, term }
}

test('every Req 62 fixture validates and covers each case', async () => {
  const { db, staff, term } = stubDatabase()
  assert.equal(await seedDraftScheduleFixtures(), true)
  assert.equal(db.users.size, REQ62_STUDENTS.length)

  const user = (label) => db.users.get(req62Email(label))
  const rania = staff[REQ62_ADVISOR_EMAIL]._id
  const omar = staff[REQ62_OTHER_ADVISOR_EMAIL]._id

  for (const spec of REQ62_STUDENTS) {
    const student = user(spec.label)
    assert.equal(student.studentId, spec.studentId)
    assert.match(student.fullName, /^Req 62 /)
    assert.equal(student.fullName, req62Name(spec.label))
  }
  assert.equal(user('normal').role, ROLES.NORMAL_STUDENT)
  assert.equal(user('no-advisor').assignedAdvisor, undefined)
  assert.equal(String(user('other-advisor').assignedAdvisor), String(omar))
  assert.equal(String(user('with-preferences').assignedAdvisor), String(rania))
  assert.equal(user('deactivated').accountStatus, ACCOUNT_STATUS.INACTIVE)

  const scheduleOf = (label) =>
    db.schedules.find((schedule) => String(schedule.student) === String(user(label)._id))
  assert.equal(db.schedules.length, 4)
  assert.equal(scheduleOf('existing-draft').status, SCHEDULE_STATUS.DRAFT)
  assert.equal(scheduleOf('processed').status, SCHEDULE_STATUS.PROCESSED)
  assert.equal(scheduleOf('ready-for-review').status, SCHEDULE_STATUS.READY_FOR_STUDENT_REVIEW)
  const reopened = scheduleOf('reopened')
  assert.equal(reopened.status, SCHEDULE_STATUS.DRAFT)
  assert.ok(reopened.reopenedAt && reopened.reopenReason)
  for (const schedule of db.schedules) {
    assert.equal(String(schedule.term), String(term._id))
    assert.equal(schedule.entries.length, 0, 'no seats are taken')
  }
  for (const label of ['with-preferences', 'no-preferences', 'double-click', 'no-advisor']) {
    assert.equal(scheduleOf(label), undefined, `${label} must start without a schedule`)
  }

  assert.equal(db.preferences.length, 1)
  assert.equal(String(db.preferences[0].student), String(user('with-preferences')._id))
  assert.deepEqual([...db.preferences[0].priorities], REQ62_PRIORITIES)
  assert.ok(REQ62_PRIORITIES.length >= 3, 'several priorities')
})

test('a second run is additive: nothing is duplicated or overwritten', async () => {
  const { db } = stubDatabase()
  await seedDraftScheduleFixtures()
  const counts = [db.users.size, db.schedules.length, db.preferences.length]
  await seedDraftScheduleFixtures()
  assert.deepEqual([db.users.size, db.schedules.length, db.preferences.length], counts)
})

test('a fixture email used by another account stops the seed', async () => {
  const { db } = stubDatabase()
  db.users.set(req62Email('with-preferences'), { _id: 1, studentId: '99-99999' })
  await assert.rejects(seedDraftScheduleFixtures(), /already used by another account/)
})
