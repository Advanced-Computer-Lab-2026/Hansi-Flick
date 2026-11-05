import assert from 'node:assert/strict'
import { test } from 'node:test'
import { withFixture } from './helpers/graduation-fixture.js'

test('Req 103: create a course-complete graduation plan for an assigned student', () =>
  withFixture(async (f) => {
    const context = await f.call(f.advisor, 'GET', `/graduation-plans/context/${f.student._id}`)
    assert.equal(context.fixedRemaining.length, 3)
    assert.equal(context.electiveSlots.length, 0)
    await f.call(
      f.otherAdvisor,
      'POST',
      '/graduation-plans',
      { student: String(f.student._id), title: 'Wrong owner' },
      403,
    )
    const plan = await f.draft()
    assert.equal(plan.placements.length, 3)
    assert.equal(plan.createdBy._id, String(f.advisor._id))
    assert.deepEqual(
      plan.assignments.map((a) => a.course._id).sort(),
      f.courses.map((c) => String(c._id)).sort(),
    )
    await f.call(
      f.advisor,
      'POST',
      '/graduation-plans',
      {
        student: String(f.student._id),
        title: 'Duplicate course',
        assignments: [f.assignments[0], f.assignments[0]],
      },
      400,
    )
  }))
