import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { after, before, test } from 'node:test'
import jwt from 'jsonwebtoken'
import mongoose from 'mongoose'
import {
  ACCOUNT_STATUS,
  MAJORS,
  NOTIFICATION_TYPES,
  ROLES,
  SCHEDULE_STATUS,
  SEASONS,
  SLOT_CHANGE_STATUS,
  SLOT_TYPES,
} from '../constants/index.js'
import { Notification, SlotChangeRequest } from '../models/index.js'

// Real Express routes and middleware, isolated query fixtures, no database connection.
process.env.NODE_ENV = 'test'
process.env.MONGO_URI = 'mongodb://127.0.0.1/unused-slot-change-test'
process.env.MONGO_DB = 'unused-slot-change-test'
process.env.JWT_SECRET = randomBytes(32).toString('hex')

const { default: app } = await import('../app.js')

const id = () => new mongoose.Types.ObjectId()

// Test users
const student = {
  _id: id(),
  role: ROLES.ADVISING_STUDENT,
  accountStatus: ACCOUNT_STATUS.ACTIVE,
  fullName: 'Test Advising Student',
  studentId: '54-54001',
  major: MAJORS.CSEN,
  currentSemester: 9,
  assignedAdvisor: id(),
}

const otherStudent = {
  ...student,
  _id: id(),
  studentId: '54-54002',
}

const normalStudent = {
  _id: id(),
  role: ROLES.NORMAL_STUDENT,
  accountStatus: ACCOUNT_STATUS.ACTIVE,
  fullName: 'Test Normal Student',
}

const advisor = {
  _id: student.assignedAdvisor,
  role: ROLES.ADVISOR,
  accountStatus: ACCOUNT_STATUS.ACTIVE,
  fullName: 'Test Advisor',
}

const users = new Map(
  [student, otherStudent, normalStudent, advisor].map((user) => [String(user._id), user]),
)

// Academic data
let term = {
  _id: id(),
  academicYear: '2026/2027',
  season: SEASONS.WINTER,
  advisingDeadline: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
}

const course = {
  _id: id(),
  code: 'CSEN 401',
  name: 'Test Course',
}

const offering = {
  _id: id(),
}

const currentSlot = {
  _id: id(),
  slotType: SLOT_TYPES.LECTURE,
  groupNumber: 1,
  meetings: [],
}

let schedule = {
  _id: id(),
  student: student._id,
  term: term._id,
  status: SCHEDULE_STATUS.READY_FOR_STUDENT_REVIEW,
  entries: [
    {
      course,
      offering,
      slots: [currentSlot],
    },
  ],
}

// Test request factory
function makeRequest(overrides = {}) {
  const request = {
    _id: id(),
    student: student._id,
    term: term._id,
    schedule: schedule._id,
    course: course._id,
    offering: offering._id,
    slotType: SLOT_TYPES.LECTURE,
    currentSlot: currentSlot._id,
    advisor: advisor._id,
    status: SLOT_CHANGE_STATUS.PENDING,
    history: [],
    createdAt: new Date(),
    ...overrides,
  }
  request.changeStatus = function (status, user, note) {
    this.status = status
    this.history.push({ status, by: user?._id ?? user, note, at: new Date() })
    return this
  }
  request.save = async function () {
    return this
  }
  return request
}

const ownRequest = makeRequest()
const otherRequest = makeRequest({ student: otherStudent._id })

let server
let baseUrl
let originalExec
let originalCreate
let originalNotificationCreate

const createdRequests = []
const createdNotifications = []
before(async () => {
  originalExec = mongoose.Query.prototype.exec
  originalCreate = SlotChangeRequest.create
  originalNotificationCreate = Notification.create

  SlotChangeRequest.create = async (data) => {
    const created = {
      _id: id(),
      ...data,
      createdAt: new Date(),
    }

    createdRequests.push(created)
    return created
  }

  Notification.create = async ([notification]) => {
    createdNotifications.push(notification)
    return [notification]
  }

  mongoose.Query.prototype.exec = async function () {
    const modelName = this.model?.modelName
    const filter = this.getFilter()

    if (modelName === 'User' && this.op === 'findOne') {
      return users.get(String(filter._id)) ?? null
    }

    if (modelName === 'StudentSchedule' && this.op === 'findOne') {
      if (
        String(filter.student) === String(student._id) &&
        String(filter.term) === String(term._id)
      ) {
        return schedule
      }

      return null
    }

    if (modelName === 'Term' && this.op === 'findOne') {
      return term
    }

    if (modelName === 'SlotChangeRequest' && this.op === 'find') {
      return [ownRequest, otherRequest].filter(
        (item) => String(item.student) === String(filter.student),
      )
    }

    if (modelName === 'SlotChangeRequest' && this.op === 'findOne') {
      const request = [ownRequest, otherRequest].find(
        (item) =>
          String(item._id) === String(filter._id) &&
          String(item.student) === String(filter.student),
      )

      return request ?? null
    }

    throw new Error(`Unexpected query: ${modelName}.${this.op}`)
  }

  server = app.listen(0, '127.0.0.1')
  await new Promise((resolve, reject) => {
    server.once('listening', resolve)
    server.once('error', reject)
  })
  baseUrl = `http://127.0.0.1:${server.address().port}`
})

after(async () => {
  mongoose.Query.prototype.exec = originalExec
  SlotChangeRequest.create = originalCreate
  Notification.create = originalNotificationCreate
  if (server) {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()))
    })
  }
})
async function request(path, user = student, options = {}) {
  const token = options.invalid
    ? 'invalid-session'
    : user &&
      jwt.sign({ sub: String(user._id), role: user.role }, process.env.JWT_SECRET, {
        expiresIn: options.expired ? -1 : 60,
      })

  const headers = {}

  if (token) headers.Cookie = `token=${token}`

  if (options.body) {
    headers['Content-Type'] = 'application/json'
  }

  const response = await fetch(`${baseUrl}/api/my-slot-change-requests${path}`, {
    method: options.method ?? 'GET',
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined,
  })

  return {
    status: response.status,
    body: await response.json(),
  }
}
test('HTTP server starts and responds to health check', async () => {
  const response = await fetch(`${baseUrl}/api/health`)
  const body = await response.json()

  assert.equal(response.status, 200)
  assert.equal(body.success, true)
})
test('advising student can submit a slot-change request', async () => {
  const result = await request('/', student, {
    method: 'POST',
    body: {
      courseId: String(course._id),
      slotType: SLOT_TYPES.LECTURE,
      currentSlotId: String(currentSlot._id),
      preferenceNote: 'Prefer an afternoon lecture.',
    },
  })

  assert.equal(result.status, 201)
  assert.equal(result.body.success, true)

  const created = createdRequests.at(-1)

  assert.ok(created)
  assert.equal(String(created.student), String(student._id))
  assert.equal(String(created.course), String(course._id))
  assert.equal(String(created.currentSlot), String(currentSlot._id))
  assert.equal(created.slotType, SLOT_TYPES.LECTURE)
  assert.equal(created.preferenceNote, 'Prefer an afternoon lecture.')
  assert.equal(created.status, SLOT_CHANGE_STATUS.PENDING)
  assert.equal(created.history.length, 1)
  assert.equal(created.history[0].status, SLOT_CHANGE_STATUS.PENDING)
  assert.equal(String(created.history[0].by), String(student._id))

  const notification = createdNotifications.at(-1)
  assert.equal(String(notification.user), String(advisor._id))
  assert.equal(notification.type, NOTIFICATION_TYPES.SLOT_CHANGE_SUBMITTED)
  assert.equal(notification.link, `/slot-change-requests/${created._id}`)
})
test('rejects a slot-change request with an invalid slot type', async () => {
  const result = await request('/', student, {
    method: 'POST',
    body: {
      courseId: String(course._id),
      slotType: 'invalid',
      currentSlotId: String(currentSlot._id),
    },
  })

  assert.equal(result.status, 400)
  assert.equal(result.body.success, false)
})
test('advising student can view only their own slot-change requests', async () => {
  const result = await request('/', student)

  assert.equal(result.status, 200)
  assert.equal(result.body.success, true)
  assert.ok(Array.isArray(result.body.data.requests))

  assert.equal(result.body.data.requests.length, 1)
  assert.equal(String(result.body.data.requests[0].student), String(student._id))
  assert.equal(result.body.data.schedule.status, SCHEDULE_STATUS.READY_FOR_STUDENT_REVIEW)
})
test('advising student can withdraw their own pending request', async () => {
  const result = await request(`/${ownRequest._id}/withdraw`, student, {
    method: 'PATCH',
  })

  assert.equal(result.status, 200)
  assert.equal(result.body.success, true)

  assert.equal(ownRequest.status, SLOT_CHANGE_STATUS.WITHDRAWN)
  assert.equal(ownRequest.history.length, 1)
  assert.equal(ownRequest.history[0].status, SLOT_CHANGE_STATUS.WITHDRAWN)
  assert.equal(String(ownRequest.history[0].by), String(student._id))

  const notification = createdNotifications.at(-1)
  assert.equal(String(notification.user), String(advisor._id))
  assert.equal(notification.type, NOTIFICATION_TYPES.SLOT_CHANGE_WITHDRAWN)
  assert.equal(notification.link, `/slot-change-requests/${ownRequest._id}`)
})
test('student cannot withdraw another student’s request', async () => {
  const result = await request(`/${ownRequest._id}/withdraw`, otherStudent, {
    method: 'PATCH',
  })

  assert.equal(result.status, 404)
  assert.equal(ownRequest.status, SLOT_CHANGE_STATUS.WITHDRAWN)
})
test('student cannot withdraw a request that is no longer pending', async () => {
  const result = await request(`/${ownRequest._id}/withdraw`, student, {
    method: 'PATCH',
  })

  assert.equal(result.status, 409)
  assert.equal(ownRequest.status, SLOT_CHANGE_STATUS.WITHDRAWN)
})
test('unauthenticated users cannot access slot-change requests', async () => {
  const result = await request('/', null)

  assert.equal(result.status, 401)
  assert.equal(result.body.success, false)
})
test('normal students cannot access advising slot-change requests', async () => {
  const result = await request('/', normalStudent)

  assert.equal(result.status, 403)
  assert.equal(result.body.success, false)
})
test('rejects an invalid slot-change request ID', async () => {
  const result = await request('/invalid-id/withdraw', student, {
    method: 'PATCH',
  })

  assert.equal(result.status, 400)
  assert.equal(result.body.success, false)
})
test('rejects a slot-change request when the schedule is not ready for review', async () => {
  const originalStatus = schedule.status
  schedule.status = SCHEDULE_STATUS.DRAFT

  try {
    const result = await request('/', student, {
      method: 'POST',
      body: {
        courseId: String(course._id),
        slotType: SLOT_TYPES.LECTURE,
        currentSlotId: String(currentSlot._id),
      },
    })

    assert.equal(result.status, 409)
    assert.equal(result.body.success, false)
  } finally {
    schedule.status = originalStatus
  }
})
test('rejects a slot-change request after the advising deadline', async () => {
  const originalDeadline = term.advisingDeadline
  term.advisingDeadline = new Date(Date.now() - 1000)

  try {
    const result = await request('/', student, {
      method: 'POST',
      body: {
        courseId: String(course._id),
        slotType: SLOT_TYPES.LECTURE,
        currentSlotId: String(currentSlot._id),
      },
    })

    assert.equal(result.status, 409)
    assert.equal(result.body.success, false)
  } finally {
    term.advisingDeadline = originalDeadline
  }
})
