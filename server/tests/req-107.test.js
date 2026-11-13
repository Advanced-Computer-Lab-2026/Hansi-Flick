import assert from 'node:assert/strict'
import { test } from 'node:test'
import { withFixture } from './helpers/graduation-fixture.js'

test('Req 107: validate finalized plans and lock them on submission', () =>
  withFixture(async (f) => {
    const draft = await f.draft(f.advisor, f.student, { assignments: [] })
    const path = `/graduation-plans/${draft._id}`
    await f.call(f.advisor, 'POST', `${path}/submit`, {}, 400)
    assert.equal((await f.call(f.advisor, 'GET', path)).status, 'draft')
    await f.call(f.advisor, 'PATCH', path, { assignments: f.assignments })
    f.offerings[2].publicationStatus = 'draft'
    await f.offerings[2].save()
    await f.call(f.advisor, 'POST', `${path}/submit`, {}, 400)
    f.offerings[2].publicationStatus = 'published'
    await f.offerings[2].save()
    await f.submit(draft)
    const submitted = await f.call(f.advisor, 'GET', path)
    assert.equal(submitted.status, 'submitted')
    assert.ok(submitted.submittedAt)
    assert.ok(submitted.history.some((h) => h.status === 'submitted'))
    await f.call(f.advisor, 'PATCH', path, { title: 'Locked' }, 409)
  }))
