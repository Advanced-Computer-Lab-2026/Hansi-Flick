import assert from 'node:assert/strict'
import { test } from 'node:test'
import { withFixture } from './helpers/graduation-fixture.js'

test('Req 112: search submitted plans by student ID, Advisor name and GUC email literally', () =>
  withFixture(async (f) => {
    const plan = await f.draft()
    await f.submit(plan)
    const other = await f.draft(f.otherAdvisor, f.otherStudent)
    await f.submit(other, f.otherAdvisor)
    for (const query of [f.student.studentId, 'ADVISOR', 'advisor@guc.edu.eg']) {
      const matches = await f.call(
        f.coordinator,
        'GET',
        `/graduation-plans?q=${encodeURIComponent(query)}`,
      )
      assert.deepEqual(
        matches.map((p) => p._id),
        [plan._id],
      )
    }
    assert.equal(
      (await f.call(f.coordinator, 'GET', '/graduation-plans?q=does-not-match')).length,
      0,
    )
    assert.equal((await f.call(f.coordinator, 'GET', '/graduation-plans?q=.*')).length, 0)
    await f.decide(plan, 'rejected', 'Correct the notes')
    assert.equal(
      (await f.call(f.coordinator, 'GET', `/graduation-plans?q=${f.student.studentId}`)).length,
      0,
    )
  }))
