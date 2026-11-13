import assert from 'node:assert/strict'
import { test } from 'node:test'
import { withFixture } from './helpers/graduation-fixture.js'

test('Req 106: keep unfinished drafts private even under crafted filters', () =>
  withFixture(async (f) => {
    const draft = await f.draft(f.advisor, f.student, { assignments: [] })
    const path = `/graduation-plans/${draft._id}`
    assert.equal(draft.status, 'draft')
    assert.equal(draft.placements.length, 0)
    for (const user of [f.coordinator, f.student, f.otherAdvisor, f.otherStudent])
      await f.call(user, 'GET', path, undefined, 404)
    assert.equal((await f.call(f.coordinator, 'GET', '/graduation-plans?status=draft')).length, 0)
    assert.equal((await f.call(f.student, 'GET', '/graduation-plans?status=draft')).length, 0)
    assert.equal((await f.call(f.advisor, 'GET', '/graduation-plans?status=draft')).length, 1)
    const saved = await f.call(f.advisor, 'PATCH', path, { notes: 'Unfinished private work' })
    assert.equal(saved.notes, 'Unfinished private work')
  }))
