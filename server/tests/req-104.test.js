import assert from 'node:assert/strict'
import { test } from 'node:test'
import { withFixture } from './helpers/graduation-fixture.js'

test('Req 104: update only the creating Advisor’s draft', () =>
  withFixture(async (f) => {
    const plan = await f.draft()
    const path = `/graduation-plans/${plan._id}`
    await f.call(f.otherAdvisor, 'PATCH', path, { title: 'Unauthorized edit' }, 404)
    const updated = await f.call(f.advisor, 'PATCH', path, {
      title: 'Revised graduation plan',
      notes: 'Clarified completion sequence',
    })
    assert.equal(updated.title, 'Revised graduation plan')
    assert.equal(updated.notes, 'Clarified completion sequence')
    assert.equal(updated.placements.length, 3)
    await f.submit(plan)
    await f.call(f.advisor, 'PATCH', path, { notes: 'Cannot change submitted plan' }, 409)
    const locked = await f.call(f.advisor, 'GET', path)
    assert.equal(locked.notes, 'Clarified completion sequence')
  }))
