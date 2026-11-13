import assert from 'node:assert/strict'
import { test } from 'node:test'
import { withFixture } from './helpers/graduation-fixture.js'

test('Req 109: require Coordinator notes and recheck eligibility before deciding exams', () =>
  withFixture(async (f) => {
    const exam = await f.prepareExam()
    const path = `/exit-exams/${exam._id}/decision`
    await f.call(f.advisor, 'POST', path, { decision: 'approved', note: 'Wrong role' }, 403)
    await f.call(f.coordinator, 'POST', path, { decision: 'approved', note: '' }, 400)
    f.offerings[2].publicationStatus = 'published'
    await f.offerings[2].save()
    await f.call(
      f.coordinator,
      'POST',
      path,
      { decision: 'approved', note: 'Repeat is now available' },
      400,
    )
    f.offerings[2].publicationStatus = 'draft'
    await f.offerings[2].save()
    const approved = await f.call(f.coordinator, 'POST', path, {
      decision: 'approved',
      note: 'No repeat offering is available',
    })
    assert.equal(approved.status, 'approved')
    assert.equal(approved.responseNote, 'No repeat offering is available')
    assert.equal(approved.decidedBy._id, String(f.coordinator._id))
    assert.ok(approved.history.some((h) => h.status === 'approved'))
    await f.call(
      f.coordinator,
      'POST',
      path,
      { decision: 'rejected', note: 'Cannot decide twice' },
      409,
    )
  }))
