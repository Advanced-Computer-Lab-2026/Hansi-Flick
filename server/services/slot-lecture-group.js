import { SLOT_TYPES } from '../constants/index.js'

const isLecture = (slot) => slot.slotType === SLOT_TYPES.LECTURE
export const PAIRED_TYPE = {
  [SLOT_TYPES.TUTORIAL]: SLOT_TYPES.LAB,
  [SLOT_TYPES.LAB]: SLOT_TYPES.TUTORIAL,
}

export function lectureGroupConflict(candidate, otherSlots, currentSlot) {
  const lecture = otherSlots.find(isLecture)
  if (isLecture(candidate)) {
    return otherSlots.some(
      (slot) => !isLecture(slot) && slot.lectureGroup !== candidate.groupNumber,
    )
      ? 'This lecture group does not match the assigned tutorial or lab'
      : null
  }
  if (candidate.lectureGroup == null) return 'This slot has no linked lecture group'

  // A course's tutorial and lab must be the same group (schedule validation, groupLink).
  const pairType = PAIRED_TYPE[candidate.slotType]
  const pair = pairType && otherSlots.find((slot) => slot.slotType === pairType)
  if (pair && pair.groupNumber !== candidate.groupNumber)
    return `Choose ${candidate.slotType} group ${pair.groupNumber} to match the assigned ${pairType}`

  const expected =
    lecture?.groupNumber ??
    otherSlots.find((slot) => !isLecture(slot) && slot.lectureGroup != null)?.lectureGroup ??
    currentSlot?.lectureGroup
  return expected != null && candidate.lectureGroup !== expected
    ? `Choose a slot linked to lecture group ${expected}`
    : null
}
