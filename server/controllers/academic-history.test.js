import assert from 'node:assert/strict'
import { afterEach, mock, test } from 'node:test'
import mongoose from 'mongoose'
import { ROLES } from '../constants/index.js'
import { User } from '../models/index.js'
import { academicHistoryStudent } from './academic-history.controller.js'

const studentId = new mongoose.Types.ObjectId()
const otherStudentId = new mongoose.Types.ObjectId()
const advisorId = new mongoose.Types.ObjectId()
const student = { _id: studentId, fullName: 'History student', assignedAdvisor: advisorId }

afterEach(() => mock.restoreAll())

function stubStudent(result = student) {
  return mock.method(User, 'findOne', (filter) => {
    assert.equal(filter.role, ROLES.ADVISING_STUDENT)
    return {
      select(fields) {
        assert.equal(fields.includes('password'), false)
        assert.equal(fields.includes('email'), false)
        return { lean: async () => result }
      },
    }
  })
}

test('an advising student resolves me and their own MongoDB ID', async () => {
  const query = stubStudent()
  const user = { _id: studentId, role: ROLES.ADVISING_STUDENT }
  for (const id of ['me', String(studentId)]) {
    assert.equal(await academicHistoryStudent({ user, params: { id } }), student)
  }
  assert.equal(query.mock.callCount(), 2)
})

test('changing the target ID is rejected before reading another student', async () => {
  const query = stubStudent()
  await assert.rejects(
    academicHistoryStudent({
      user: { _id: studentId, role: ROLES.ADVISING_STUDENT },
      params: { id: String(otherStudentId) },
      query: { role: ROLES.ADVISOR },
      body: { role: ROLES.COORDINATOR },
    }),
    { statusCode: 403 },
  )
  assert.equal(query.mock.callCount(), 0)
})

test('advisors and coordinators can resolve students assigned to a different advisor', async () => {
  stubStudent()
  for (const role of [ROLES.ADVISOR, ROLES.COORDINATOR]) {
    const user = { _id: new mongoose.Types.ObjectId(), role }
    assert.notEqual(String(user._id), String(student.assignedAdvisor))
    assert.equal(await academicHistoryStudent({ user, params: { id: String(studentId) } }), student)
  }
})

test('invalid IDs and absent advising students use standard errors', async () => {
  const query = stubStudent(null)
  const user = { _id: advisorId, role: ROLES.ADVISOR }
  await assert.rejects(academicHistoryStudent({ user, params: { id: 'invalid' } }), {
    statusCode: 400,
  })
  assert.equal(query.mock.callCount(), 0)
  await assert.rejects(academicHistoryStudent({ user, params: { id: String(studentId) } }), {
    statusCode: 404,
  })
})
