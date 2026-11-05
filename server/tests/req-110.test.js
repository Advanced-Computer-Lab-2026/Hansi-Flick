import assert from 'node:assert/strict'
import { test } from 'node:test'
import { withFixture } from './helpers/graduation-fixture.js'

test('Req 110: list submitted plans by creating Advisor and Coordinator visibility', () =>
  withFixture(async (f) => {
    const privatePlan = await f.draft()
    const submitted = await f.draft()
    await f.submit(submitted)
    const other = await f.draft(f.otherAdvisor, f.otherStudent)
    await f.submit(other, f.otherAdvisor)
    const coordinatorPlans = await f.call(f.coordinator, 'GET', '/graduation-plans')
    assert.equal(coordinatorPlans.length, 2)
    assert.ok(!coordinatorPlans.some((p) => p._id === privatePlan._id))
    assert.ok(coordinatorPlans.every((p) => p.status === 'submitted'))
    const own = await f.call(f.advisor, 'GET', '/graduation-plans')
    assert.equal(own.length, 2)
    assert.ok(own.every((p) => p.createdBy._id === String(f.advisor._id)))
    await f.call(f.otherAdvisor, 'GET', `/graduation-plans/${submitted._id}`, undefined, 404)
  }))
