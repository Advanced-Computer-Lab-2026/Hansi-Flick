import { createHash } from 'node:crypto'
import { RECORD_SEASONS } from '../constants/index.js'
import { AcademicRecord, Course, Term } from '../models/index.js'

export function isAcademicYear(value) {
  if (typeof value !== 'string' || !/^\d{4}\/\d{4}$/.test(value)) return false
  const [start, end] = value.split('/').map(Number)
  return end === start + 1
}

// Historical years come from attempts; the current year remains available before grading.
export async function getTranscriptYears(student) {
  const history = await AcademicRecord.distinct('academicYear', { student: student._id })
  const currentTerm = await Term.findCurrent()
  return {
    student,
    years: [...new Set([...history, currentTerm?.academicYear].filter(isAcademicYear))]
      .sort()
      .reverse(),
    issues: history
      .filter((year) => !isAcademicYear(year))
      .map((year) => ({
        message: `Academic history contains an invalid year: ${year}`,
      })),
  }
}

export async function getTranscript(student, academicYear) {
  const attempts = await AcademicRecord.find({ student: student._id, academicYear })
    .select('course academicYear season grade status')
    .sort({ _id: 1 })
    .lean()
  const courses = await Course.find({ _id: { $in: attempts.map((record) => record.course) } })
    .select('code name creditHours curriculum')
    .lean()
  const byId = new Map(courses.map((course) => [String(course._id), course]))
  const issues = []
  const records = attempts.map((record) => {
    const courseId = record.course ? String(record.course) : null
    const course = byId.get(courseId) ?? null
    if (!course) {
      issues.push({
        recordId: record._id,
        courseId,
        message: 'Referenced course is missing from the catalogue',
      })
    }
    return { ...record, courseId, course }
  })
  const seasons = Object.values(RECORD_SEASONS)
  records.sort((a, b) => seasons.indexOf(a.season) - seasons.indexOf(b.season))
  // Keep every attempt and its recorded grade/status for req 56's eventual export.
  const transcript = { student, academicYear, records, issues }
  // Hash the authoritative displayed fields, including catalogue and identity changes.
  const revision = createHash('sha256').update(JSON.stringify(transcript)).digest('hex')
  return { ...transcript, revision }
}
