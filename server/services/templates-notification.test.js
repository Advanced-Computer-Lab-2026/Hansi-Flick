import assert from 'node:assert/strict'
import { test } from 'node:test'
import mongoose from 'mongoose'
import {
  ACCOUNT_STATUS,
  MAJORS,
  NOTIFICATION_TYPES,
  PUBLICATION_STATUS,
  ROLES,
  SCHEDULE_STATUS,
} from '../constants/index.js'
import { Notification, ScheduleTemplate, Slot, StudentSchedule, User } from '../models/index.js'
import { assignStudents } from './templates.service.js'

const id = () => new mongoose.Types.ObjectId()

test('assigning students sends a schedule-processed notification in the transaction', async (t) => {
  const student = {
    _id: id(),
    role: ROLES.NORMAL_STUDENT,
    accountStatus: ACCOUNT_STATUS.ACTIVE,
    major: MAJORS.CSEN,
    currentSemester: 5,
    studyGroup: null,
    async save() {},
  }
  const coordinator = { _id: id() }
  const termId = id()
  const courseId = id()
  const offeringId = id()
  const slotId = id()
  const template = {
    _id: id(),
    term: termId,
    major: MAJORS.CSEN,
    semester: 5,
    studyGroup: 3,
    status: PUBLICATION_STATUS.PUBLISHED,
    entries: [
      {
        slots: [slotId],
        toObject() {
          return { course: courseId, offering: offeringId, slots: [slotId] }
        },
      },
    ],
  }
  const notifications = []
  const savedSchedules = []
  const session = {
    async withTransaction(work) {
      await work(this)
    },
    async endSession() {},
  }

  t.mock.method(ScheduleTemplate, 'findById', async () => template)
  t.mock.method(User, 'find', async () => [student])
  t.mock.method(StudentSchedule, 'find', async () => [])
  t.mock.method(Slot, 'updateOne', async () => ({ modifiedCount: 1 }))
  t.mock.method(mongoose, 'startSession', async () => session)
  t.mock.method(StudentSchedule.prototype, 'save', async function () {
    savedSchedules.push(this)
    return this
  })
  t.mock.method(Notification, 'create', async ([notification], options) => {
    notifications.push({ ...notification, session: options.session })
    return [notification]
  })

  await assignStudents(String(template._id), { studentIds: [String(student._id)] }, coordinator)

  assert.equal(savedSchedules.length, 1)
  assert.equal(savedSchedules[0].status, SCHEDULE_STATUS.PROCESSED)
  assert.equal(notifications.length, 1)
  assert.equal(String(notifications[0].user), String(student._id))
  assert.equal(notifications[0].type, NOTIFICATION_TYPES.SCHEDULE_PROCESSED)
  assert.equal(notifications[0].link, '/my-schedule')
  assert.equal(notifications[0].session, session)
})
