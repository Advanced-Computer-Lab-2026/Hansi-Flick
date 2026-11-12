import { SCHEDULE_STATUS, SEASONS } from '../../constants/index.js'

// Browser-only practice data. Never passed to a real schedule API or database.
export function previewBuilder() {
  const offerings = [
    ['practice-math', 'MATH 203', 'Mathematics II', 8],
    ['practice-csen', 'CSEN 301', 'Practice core course', 6],
    ['practice-german', 'DE 201', 'Practice humanities course', 4],
    ['practice-physics', 'PHYS 202', 'Physics II', 5],
    ['practice-large', 'CSEN 901', 'Practice credit-limit course', 12],
  ].map(([_id, code, name, creditHours]) => ({
    _id,
    course: { _id: `course-${_id}`, code, name, creditHours },
  }))
  return {
    student: { fullName: 'Practice advising student', studentId: 'Practice' },
    term: { academicYear: '2026/2027', season: SEASONS.WINTER },
    schedule: {
      _id: 'practice-schedule',
      status: SCHEDULE_STATUS.DRAFT,
      updatedAt: null,
      entries: [
        { course: offerings[0].course, offering: offerings[0]._id, slots: [], isMandatory: true },
      ],
    },
    eligibleOfferings: offerings.slice(1),
    allowance: 30,
    activatedExtraHours: 0,
    editable: true,
  }
}

export function previewSelection(ids) {
  const base = previewBuilder()
  if (!Array.isArray(ids) || new Set(ids).size !== ids.length)
    throw new Error('Saved practice selections are invalid')
  const optional = ids.map((id) => {
    const offering = base.eligibleOfferings.find((item) => item._id === id)
    if (!offering) throw new Error('A saved practice course is unavailable')
    return { course: offering.course, offering: offering._id, slots: [], isMandatory: false }
  })
  const entries = [...base.schedule.entries, ...optional]
  if (entries.reduce((sum, entry) => sum + entry.course.creditHours, 0) > base.allowance)
    throw new Error('The practice draft exceeds its allowed credit hours')
  return entries
}
