import {
  COURSE_RECORD_STATUS_LABELS,
  GRADE_SCALE,
  RECORD_SEASONS,
  SEASON_LABELS,
} from '../constants/index.js'

// Server copy of client/src/pages/student-workspace/transcript-format.js, so the
// server never imports page code. Keep both in sync: transcript-download.test.js
// checks that they agree.

export function formatTranscriptGrade(grade) {
  if (grade == null) return 'Not graded'
  const mapped = GRADE_SCALE.find(({ value }) => value === grade)
  return mapped ? `${mapped.letter} (${grade})` : String(grade)
}

// One presentation contract for requirement 55's table and requirement 56's PDF.
export function transcriptCells(record) {
  return [
    record.course?.code ?? 'Missing course',
    record.course?.name ?? `Missing catalogue reference: ${record.courseId ?? 'unknown'}`,
    record.course?.creditHours ?? 'Not available',
    formatTranscriptGrade(record.grade),
    COURSE_RECORD_STATUS_LABELS[record.status] ?? record.status,
  ]
}

export function transcriptSections(transcript) {
  const seasons = [
    ...new Set([
      ...Object.values(RECORD_SEASONS),
      ...transcript.records.map((record) => record.season),
    ]),
  ]
  return seasons
    .map((season) => ({
      season,
      label: SEASON_LABELS[season] ?? season,
      records: transcript.records.filter((record) => record.season === season),
    }))
    .filter(({ records }) => records.length)
}

export function transcriptFilename(transcript) {
  const safe = (value) =>
    String(value)
      .replace(/[^a-zA-Z0-9_-]/g, '-')
      .slice(0, 100)
  return `transcript-${safe(transcript.student.studentId)}-${safe(transcript.academicYear)}.pdf`
}
