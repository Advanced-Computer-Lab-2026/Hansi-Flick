import assert from 'node:assert/strict'
import { test } from 'node:test'
import { SLOT_TYPES } from '../constants/index.js'
import { lectureGroupConflict } from './slot-lecture-group.js'

// Reqs 47-48, 76-77: a slot must keep the course valid for processing (req 79).
const lecture = (group) => ({ slotType: SLOT_TYPES.LECTURE, groupNumber: group })
const tutorial = (group, lectureGroup) => ({
  slotType: SLOT_TYPES.TUTORIAL,
  groupNumber: group,
  lectureGroup,
})
const lab = (group, lectureGroup) => ({
  slotType: SLOT_TYPES.LAB,
  groupNumber: group,
  lectureGroup,
})

test('a tutorial or lab must belong to the assigned lecture group', () => {
  assert.equal(lectureGroupConflict(tutorial(3, 1), [lecture(1)]), null)
  assert.match(lectureGroupConflict(tutorial(7, 2), [lecture(1)]), /lecture group 1/)
  assert.match(lectureGroupConflict(lecture(2), [tutorial(3, 1)]), /does not match/)
})

test("a course's tutorial and lab must be the same group", () => {
  // Ali's DMET 502: tutorial 2 + lab 2; tutorial 1 would leave the schedule unprocessable.
  assert.match(
    lectureGroupConflict(tutorial(1, 1), [lecture(1), lab(2, 1)]),
    /tutorial group 2 to match the assigned lab/,
  )
  assert.match(
    lectureGroupConflict(lab(1, 1), [lecture(1), tutorial(2, 1)]),
    /lab group 2 to match the assigned tutorial/,
  )
  assert.equal(lectureGroupConflict(tutorial(2, 1), [lecture(1), lab(2, 1)]), null)
  // Without the other half assigned yet, any group in the lecture group is fine.
  assert.equal(lectureGroupConflict(tutorial(1, 1), [lecture(1)]), null)
})
