import assert from 'node:assert/strict'
import { test } from 'node:test'
import { withFixture } from './helpers/graduation-fixture.js'

test('Req 108: request an exam only for the sole unrepeatable failed course', () =>
  withFixture(async (f) => {
    const payload = {
      student: String(f.student._id),
      course: String(f.courses[2]._id),
      reason: 'No repeat available',
    }
    await f.call(f.advisor, 'POST', '/exit-exams', payload, 400)
    const request = await f.prepareExam()
    assert.equal(request.status, 'pending')
    assert.equal(request.course._id, String(f.courses[2]._id))
    assert.equal(request.requestedBy._id, String(f.advisor._id))
    await f.call(f.advisor, 'POST', '/exit-exams', payload, 409)
    await f.call(f.otherAdvisor, 'POST', '/exit-exams', payload, 403)
    await f.call(f.advisor, 'POST', '/exit-exams', { ...payload, reason: '' }, 400)
    assert.ok(request.reason.length > 0)
    assert.equal(request.placementEvidence, undefined)
  }))
