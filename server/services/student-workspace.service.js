import { COURSE_RECORD_STATUS } from '../constants/index.js'
import AppError from '../utils/app-error.js'

const CANDIDATE_STATUSES = [COURSE_RECORD_STATUS.FAILED, COURSE_RECORD_STATUS.UNATTENDED]

// Base seed treats a failed attempt followed by a pass as resolved. Keep all
// unresolved evidence instead of inventing an ordering for makeup seasons.
export function getMandatoryCourseCandidates(records) {
  const passedCourses = new Set(
    records
      .filter((record) => record.status === COURSE_RECORD_STATUS.PASSED)
      .map((record) => String(record.course?._id ?? record.course)),
  )
  const candidates = new Map()

  for (const record of records) {
    if (!CANDIDATE_STATUSES.includes(record.status)) continue
    if (!record.course?.code) {
      throw new AppError(409, 'An academic record references a missing course. Contact support')
    }
    const courseId = String(record.course._id)
    if (passedCourses.has(courseId)) continue

    if (!candidates.has(courseId)) {
      candidates.set(courseId, { course: record.course, reasons: [], attempts: [] })
    }
    const candidate = candidates.get(courseId)
    if (!candidate.reasons.includes(record.status)) candidate.reasons.push(record.status)
    candidate.attempts.push({
      _id: record._id,
      academicYear: record.academicYear,
      season: record.season,
      status: record.status,
      grade: record.grade,
    })
  }

  return [...candidates.values()].sort((a, b) => a.course.code.localeCompare(b.course.code))
}
