import assert from 'node:assert/strict'
import test from 'node:test'
import { previewBuilder, previewSelection } from './builder-preview.js'
import { displayedCredits, optionalIds, sameSelection } from './builder-helpers.js'

test('practice selections round trip without dropping the mandatory course', () => {
  const base = previewBuilder()
  const entries = previewSelection(['practice-csen', 'practice-german'])
  assert.deepEqual(optionalIds(entries), ['practice-csen', 'practice-german'])
  assert.deepEqual(entries[0], base.schedule.entries[0])
  assert.deepEqual(previewSelection(JSON.parse(JSON.stringify(optionalIds(entries)))), entries)
  assert.deepEqual(displayedCredits(entries, base.allowance, 0), {
    selected: 18,
    allowed: 30,
    extra: 0,
    remaining: 12,
  })
})

test('practice restoration rejects unknown or duplicate courses and never treats mandatory as optional', () => {
  assert.throws(() => previewSelection(['practice-math']), /unavailable/)
  assert.throws(() => previewSelection(['practice-csen', 'practice-csen']), /invalid/)
  assert.throws(() => previewSelection(null), /invalid/)
  assert.throws(
    () =>
      previewSelection(['practice-csen', 'practice-german', 'practice-physics', 'practice-large']),
    /exceeds/,
  )
  assert.equal(sameSelection(['a', 'b'], ['b', 'a']), true)
  assert.equal(sameSelection(['a'], ['a', 'b']), false)
  assert.equal(displayedCredits([], null, 0).remaining, null)
})
