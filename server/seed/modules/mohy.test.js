import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { afterEach, mock, test } from 'node:test'
import mongoose from 'mongoose'
import { Preference, Term, User } from '../../models/index.js'
import seed from './mohy.js'

afterEach(() => mock.restoreAll())

test('the additive fixture validates, matches Postman expectations and preserves later submissions', async () => {
  const student = { _id: new mongoose.Types.ObjectId(), studentId: '58-11562' }
  const term = { _id: new mongoose.Types.ObjectId() }
  mock.method(User, 'findOne', async () => student)
  mock.method(Term, 'findCurrent', async () => term)
  let submission = null
  mock.method(Preference, 'exists', async (filter) => {
    assert.equal(String(filter.student), String(student._id))
    assert.equal(String(filter.term), String(term._id))
    return submission ? { _id: submission._id } : null
  })
  const create = mock.method(Preference, 'create', async (data) => {
    submission = new Preference(data)
    await submission.validate()
    return submission
  })

  assert.equal(await seed(), true)
  const collection = JSON.parse(
    readFileSync(
      new URL('../../../docs/postman/mohy-requirement-58.postman_collection.json', import.meta.url),
      'utf8',
    ),
  )
  const variables = Object.fromEntries(collection.variable.map(({ key, value }) => [key, value]))
  assert.deepEqual([...submission.priorities], JSON.parse(variables.expectedPriorities))
  assert.equal(submission.preferredTimeRanges.length, Number(variables.expectedPreferredRangeCount))

  submission.note = 'A later student submission'
  submission.priorities.reverse()
  const saved = submission.toObject()
  assert.equal(await seed(), false)
  assert.deepEqual(submission.toObject(), saved)
  assert.equal(create.mock.callCount(), 1)
})

test('the additive fixture requires an existing student and term before writing', async () => {
  const create = mock.method(Preference, 'create', () => assert.fail('Must not write'))
  const findStudent = mock.method(User, 'findOne', async () => null)
  await assert.rejects(seed(), /requires Yasmin/)
  findStudent.mock.mockImplementation(async () => ({ _id: new mongoose.Types.ObjectId() }))
  mock.method(Term, 'findCurrent', async () => null)
  await assert.rejects(seed(), /requires an academic term/)
  assert.equal(create.mock.callCount(), 0)
})
