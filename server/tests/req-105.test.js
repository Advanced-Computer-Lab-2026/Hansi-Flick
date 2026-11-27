import assert from 'node:assert/strict'
import { test } from 'node:test'
import { withFixture } from './helpers/graduation-fixture.js'

test('Req 105: delete owned drafts and protect submitted plans', () =>
  withFixture(async (f) => {
    const plan = await f.draft()
    const path = `/graduation-plans/${plan._id}`
    await f.call(f.otherAdvisor, 'DELETE', path, undefined, 404)
    await f.call(f.coordinator, 'DELETE', path, undefined, 403)
    await f.call(f.advisor, 'DELETE', path)
    await f.call(f.advisor, 'GET', path, undefined, 404)
    const submitted = await f.draft()
    await f.submit(submitted)
    await f.call(f.advisor, 'DELETE', `/graduation-plans/${submitted._id}`, undefined, 409)
    assert.equal(
      (await f.call(f.advisor, 'GET', `/graduation-plans/${submitted._id}`)).status,
      'submitted',
    )
  }))
