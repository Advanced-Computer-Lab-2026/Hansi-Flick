import assert from 'node:assert/strict'
import { test } from 'node:test'
import { semestersAhead } from './term-semester.js'

test('a future term moves the student on, up to semester 10', () => {
  assert.equal(semestersAhead(5, 1), 6)
  assert.equal(semestersAhead(7, 2), 9)
  assert.equal(semestersAhead(9, 3), 10)
  assert.equal(semestersAhead(10, 1), 10)
})

test('the current term, or no semester, leaves it as it is', () => {
  assert.equal(semestersAhead(5, 0), 5)
  assert.equal(semestersAhead(null, 1), null)
})
