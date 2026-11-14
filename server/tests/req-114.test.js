import assert from 'node:assert/strict'
import { test } from 'node:test'
import { withFixture } from './helpers/graduation-fixture.js'

test('Req 114: show students only their own accepted graduation plans', () =>
  withFixture(async (f) => {
    const plan = await f.draft()
    const path = `/graduation-plans/${plan._id}`
    await f.call(f.student, 'GET', path, undefined, 404)
    assert.equal((await f.call(f.student, 'GET', '/graduation-plans')).length, 0)
    await f.submit(plan)
    await f.call(f.student, 'GET', path, undefined, 404)
    await f.decide(plan)
    const accepted = await f.call(f.student, 'GET', path)
    assert.equal(accepted.status, 'accepted')
    assert.equal(accepted.student._id, String(f.student._id))
    await f.call(f.otherStudent, 'GET', path, undefined, 404)
    await f.call(f.student, 'PATCH', path, { title: 'Student cannot edit' }, 403)
    assert.equal((await f.call(f.student, 'GET', '/graduation-plans')).length, 1)
  }))
