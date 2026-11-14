import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { after, before, test } from 'node:test'
import jwt from 'jsonwebtoken'
import mongoose from 'mongoose'
import { ACCOUNT_STATUS, NOTIFICATION_TYPES, ROLES } from '../constants/index.js'
import { Notification } from '../models/index.js'

process.env.NODE_ENV = 'test'
process.env.MONGO_URI = 'mongodb://127.0.0.1/unused-advisor-notification-test'
process.env.MONGO_DB = 'unused-advisor-notification-test'
process.env.JWT_SECRET = randomBytes(32).toString('hex')

const { default: app } = await import('../app.js')

const id = () => new mongoose.Types.ObjectId()
const coordinator = {
  _id: id(),
  role: ROLES.COORDINATOR,
  accountStatus: ACCOUNT_STATUS.ACTIVE,
}
const advisor = {
  _id: id(),
  role: ROLES.ADVISOR,
  accountStatus: ACCOUNT_STATUS.ACTIVE,
  inAdvisingSystem: true,
  fullName: 'Test Advisor',
  email: 'advisor@guc.edu.eg',
}
const student = {
  _id: id(),
  role: ROLES.ADVISING_STUDENT,
  accountStatus: ACCOUNT_STATUS.ACTIVE,
  fullName: 'Test Student',
  studentId: '54-54001',
  advisorHistory: [],
  async save() {},
}
const users = new Map([coordinator, advisor, student].map((user) => [String(user._id), user]))

let server
let baseUrl

before(async () => {
  server = app.listen(0, '127.0.0.1')
  await new Promise((resolve, reject) => {
    server.once('listening', resolve)
    server.once('error', reject)
  })
  baseUrl = `http://127.0.0.1:${server.address().port}`
})

after(async () => {
  if (server) {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()))
    })
  }
})

test('advisor assignment notifies the newly assigned advisor', async (t) => {
  const notifications = []
  const session = {
    async withTransaction(work) {
      await work()
    },
    async endSession() {},
  }

  t.mock.method(mongoose.Query.prototype, 'exec', async function () {
    const filter = this.getFilter()
    return users.get(String(filter._id)) ?? null
  })
  t.mock.method(mongoose, 'startSession', async () => session)
  t.mock.method(Notification, 'create', async ([notification]) => {
    notifications.push(notification)
    return [notification]
  })

  const token = jwt.sign(
    { sub: String(coordinator._id), role: coordinator.role },
    process.env.JWT_SECRET,
  )
  const response = await fetch(`${baseUrl}/api/advisors/assignments/${student._id}`, {
    method: 'PATCH',
    headers: {
      Cookie: `token=${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ advisorId: String(advisor._id) }),
  })
  const body = await response.json()

  assert.equal(response.status, 200)
  assert.equal(body.success, true)
  assert.equal(String(student.assignedAdvisor), String(advisor._id))
  assert.equal(notifications.length, 1)
  assert.equal(String(notifications[0].user), String(advisor._id))
  assert.equal(notifications[0].type, NOTIFICATION_TYPES.STUDENT_ASSIGNED)
  assert.equal(notifications[0].link, `/students/${student._id}`)
})
