import assert from 'node:assert/strict'
import { test } from 'node:test'
import { withFixture } from './helpers/graduation-fixture.js'

test('Req 115: limit exam status and Coordinator responses to the requesting student', () =>
  withFixture(async (f) => {
    const exam = await f.prepareExam()
    const path = `/exit-exams/${exam._id}`
    const pending = await f.call(f.student, 'GET', path)
    assert.equal(pending.status, 'pending')
    await f.call(f.otherStudent, 'GET', path, undefined, 404)
    await f.call(f.otherAdvisor, 'GET', path, undefined, 404)
    await f.call(f.coordinator, 'POST', `${path}/decision`, {
      decision: 'rejected',
      note: 'A repeat must be arranged before submission',
    })
    const rejected = await f.call(f.student, 'GET', path)
    assert.equal(rejected.status, 'rejected')
    assert.equal(rejected.responseNote, 'A repeat must be arranged before submission')
    assert.equal(rejected.placementEvidence, undefined)
    assert.equal((await f.call(f.student, 'GET', '/exit-exams')).length, 1)
    assert.equal((await f.call(f.otherStudent, 'GET', '/exit-exams')).length, 0)
  }))
