// Where each schedule-building step lives (see components/ScheduleSteps.jsx).
// Steps 1, 2 and 4 are cards of the schedule builder (?step=), step 3 is the slot
// assignment page. termId keeps the chosen semester.
export function stepPath(studentId, key, termId) {
  const term = termId ? `term=${termId}` : ''
  if (key === 'groups') return `/students/${studentId}/slot-assignment${term ? `?${term}` : ''}`
  return `/students/${studentId}/schedule-builder?${term ? `${term}&` : ''}step=${key}`
}
