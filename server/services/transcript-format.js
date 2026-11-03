import {
  COURSE_RECORD_STATUS_LABELS,
  FACULTY_LABELS,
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

// Columns of the real GUC transcript, which the product manager asked us to follow.
export const TRANSCRIPT_HEADINGS = Object.freeze([
  'Semester',
  'Course name',
  'Numeric',
  'Grade',
  'Hours',
])

// The curriculum semester of the course for this student's major.
function curriculumSemester(course, student) {
  const placements = course?.curriculum ?? []
  const placement = placements.find((p) => p.major === student?.major) ?? placements[0]
  return placement?.semester ?? '—'
}

// One presentation contract for requirement 55's table and requirement 56's PDF:
// Semester | Course name | Numeric | Grade | Hours.
export function transcriptCells(record, student) {
  const letter = GRADE_SCALE.find(({ value }) => value === record.grade)?.letter
  return [
    curriculumSemester(record.course, student),
    record.course
      ? `${record.course.code} ${record.course.name}`
      : `Missing catalogue reference: ${record.courseId ?? 'unknown'}`,
    record.grade == null ? '—' : record.grade.toFixed(2),
    record.grade == null
      ? (COURSE_RECORD_STATUS_LABELS[record.status] ?? record.status)
      : (letter ?? String(record.grade)),
    record.course?.creditHours ?? '—',
  ]
}

// Exam periods of an academic year in date order, named as on the GUC transcript:
// for 2026/2027, "Winter 2026", "Spring 2027 February Makeup" (the first makeup),
// "Spring 2027", "Summer 2027 Round 1" and "Summer 2027 Second Makeup".
const PERIODS = [
  [RECORD_SEASONS.WINTER, (first) => `Winter ${first}`],
  [RECORD_SEASONS.FIRST_MAKEUP, (first, second) => `Spring ${second} February Makeup`],
  [RECORD_SEASONS.SPRING, (first, second) => `Spring ${second}`],
  [RECORD_SEASONS.SUMMER, (first, second) => `Summer ${second} Round 1`],
  [RECORD_SEASONS.SECOND_MAKEUP, (first, second) => `Summer ${second} Second Makeup`],
]

export function periodLabel(season, academicYear) {
  const [first, second] = String(academicYear).split('/')
  const name = PERIODS.find(([value]) => value === season)?.[1]
  return name ? name(first, second) : (SEASON_LABELS[season] ?? season)
}

// GPA weighted by credit hours over graded courses (GUC scale, lower is better),
// and the hours of every course listed.
export function periodSummary(records) {
  const graded = records.filter((r) => r.grade != null && r.course?.creditHours)
  const gradedHours = graded.reduce((sum, r) => sum + r.course.creditHours, 0)
  const points = graded.reduce((sum, r) => sum + r.grade * r.course.creditHours, 0)
  return {
    gpa: gradedHours ? (points / gradedHours).toFixed(2) : '—',
    hours: records.reduce((sum, r) => sum + (r.course?.creditHours ?? 0), 0),
  }
}

export function transcriptSections(transcript) {
  const seasons = [
    ...new Set([
      ...PERIODS.map(([season]) => season),
      ...transcript.records.map((record) => record.season),
    ]),
  ]
  return seasons
    .map((season) => {
      const records = transcript.records.filter((record) => record.season === season)
      return {
        season,
        label: periodLabel(season, transcript.academicYear),
        records,
        summary: periodSummary(records),
      }
    })
    .filter(({ records }) => records.length)
}

// The footer line of the real transcript, using the student's recorded GPA.
export function cumulativeGpaLine(student) {
  const faculty = FACULTY_LABELS[student?.faculty] ?? 'the faculty'
  const gpa = typeof student?.gpa === 'number' ? student.gpa.toFixed(2) : 'not available'
  return `Current cumulative GPA for ${faculty}: ${gpa}`
}

export function transcriptFilename(transcript) {
  const safe = (value) =>
    String(value)
      .replace(/[^a-zA-Z0-9_-]/g, '-')
      .slice(0, 100)
  return `transcript-${safe(transcript.student.studentId)}-${safe(transcript.academicYear)}.pdf`
}
