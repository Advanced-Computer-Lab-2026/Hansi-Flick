import { GRADE_SCALE } from '../../constants/index.js'

export function formatTranscriptGrade(grade) {
  if (grade == null) return 'Not graded'
  const mapped = GRADE_SCALE.find(({ value }) => value === grade)
  return mapped ? `${mapped.letter} (${grade})` : String(grade)
}
