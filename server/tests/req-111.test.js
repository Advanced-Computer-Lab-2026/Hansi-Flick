import assert from 'node:assert/strict'
import { test } from 'node:test'
import { withFixture } from './helpers/graduation-fixture.js'

test('Req 111: filter submitted plans by status, Advisor and inclusive submission dates', () =>
  withFixture(async (f) => {
    const accepted = await f.draft()
    await f.submit(accepted)
    await f.decide(accepted)
    const submitted = await f.draft(f.otherAdvisor, f.otherStudent)
    await f.submit(submitted, f.otherAdvisor)
    const today = new Date().toISOString().slice(0, 10)
    const filtered = await f.call(
      f.coordinator,
      'GET',
      `/graduation-plans?status=accepted&advisor=${f.advisor._id}&from=${today}&to=${today}`,
    )
    assert.deepEqual(
      filtered.map((p) => p._id),
      [accepted._id],
    )
    assert.equal(
      (
        await f.call(
          f.coordinator,
          'GET',
          `/graduation-plans?status=submitted&advisor=${f.advisor._id}`,
        )
      ).length,
      0,
    )
    assert.equal(
      (await f.call(f.coordinator, 'GET', '/graduation-plans?from=2000-01-01&to=2000-12-31'))
        .length,
      0,
    )
    await f.call(f.coordinator, 'GET', '/graduation-plans?from=2026-02-31', undefined, 400)
    await f.call(
      f.coordinator,
      'GET',
      '/graduation-plans?from=2026-11-06&to=2026-11-05',
      undefined,
      400,
    )
  }))
