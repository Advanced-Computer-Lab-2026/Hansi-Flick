import assert from 'node:assert/strict'
import { test } from 'node:test'
import { withFixture } from './helpers/graduation-fixture.js'

test('Req 113: record decisions and return rejected plans to private drafts for resubmission', () =>
  withFixture(async (f) => {
    const plan = await f.draft()
    await f.submit(plan)
    const path = `/graduation-plans/${plan._id}`
    await f.call(f.coordinator, 'POST', `${path}/decision`, { decision: 'accepted', note: '' }, 400)
    await f.decide(plan, 'rejected', 'Please clarify the completion sequence')
    await f.call(f.coordinator, 'GET', path, undefined, 404)
    const returned = await f.call(f.advisor, 'GET', path)
    assert.equal(returned.status, 'draft')
    assert.equal(returned.responseNote, 'Please clarify the completion sequence')
    assert.ok(
      returned.history.some(
        (h) => h.status === 'draft' && h.note === 'Please clarify the completion sequence',
      ),
    )
    await f.call(f.advisor, 'PATCH', path, { notes: 'Sequence clarified' })
    await f.submit(plan)
    await f.decide(plan)
    assert.equal((await f.call(f.coordinator, 'GET', path)).status, 'accepted')
  }))
