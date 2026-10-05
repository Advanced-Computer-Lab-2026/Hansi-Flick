import { COURSE_RECORD_STATUS, COURSE_TYPES, MAJORS, RECORD_SEASONS } from '../constants/index.js'
import { AcademicRecord, Course, User } from '../models/index.js'

const { PASSED, CURRENT } = COURSE_RECORD_STATUS
const COURSE_FIELDS = 'code name creditHours courseType curriculum prerequisites offeringSeasons'
// Official curriculum: two four-hour elective slots in semesters 9 and 10.
// Mohy approved filling these in order with distinct passed/current electives.
const ELECTIVE_SLOTS = [9, 10].flatMap((semester) =>
  ['Elective I', 'Elective II'].map((name, index) => ({
    id: `elective-${semester}-${index + 1}`,
    kind: 'electiveSlot',
    code: null,
    name,
    semester,
    creditHours: 4,
    prerequisites: null,
    offeringSeasons: null,
    attempts: [],
  })),
)

const qualifies = (record) => [PASSED, CURRENT].includes(record.status)
const recordOrder = (a, b) =>
  a.academicYear.localeCompare(b.academicYear) ||
  Object.values(RECORD_SEASONS).indexOf(a.season) -
    Object.values(RECORD_SEASONS).indexOf(b.season) ||
  String(a._id).localeCompare(String(b._id))

export function buildAcademicHistory(student, records, courses, advisor = null) {
  const byId = new Map(courses.map((course) => [String(course._id), course]))
  const attempts = new Map()
  const issues = []
  const hasCurriculum = [MAJORS.CSEN, MAJORS.DMET].includes(student.major)
  const inCurriculum = (course) =>
    hasCurriculum && course.curriculum?.some((placement) => placement.major === student.major)

  for (const record of [...records].sort(recordOrder)) {
    const key = String(record.course)
    if (!attempts.has(key)) attempts.set(key, [])
    attempts.get(key).push({
      _id: record._id,
      academicYear: record.academicYear,
      season: record.season,
      status: record.status,
      grade: record.grade ?? null,
    })
    if (!byId.has(key)) issues.push(`A recorded course (${key}) is missing from the catalogue.`)
  }

  const courseRow = (id) => {
    const key = String(id)
    const course = byId.get(key)
    return {
      id: key,
      kind: 'course',
      code: course?.code ?? null,
      name: course?.name ?? 'Course unavailable',
      creditHours: course?.creditHours ?? null,
      courseType: course?.courseType ?? null,
      semester: course?.curriculum?.find((p) => p.major === student.major)?.semester ?? null,
      prerequisites: course
        ? (course.prerequisites ?? []).map((prerequisite) => {
            const found = byId.get(String(prerequisite))
            if (!found)
              issues.push(`A prerequisite for ${course.code} is missing from the catalogue.`)
            return {
              _id: prerequisite,
              code: found?.code ?? null,
              name: found?.name ?? 'Prerequisite unavailable',
            }
          })
        : null,
      offeringSeasons: course?.offeringSeasons ?? null,
      attempts: attempts.get(key) ?? [],
    }
  }

  const completed = []
  const current = []
  const satisfied = new Set()
  for (const [id, rows] of attempts) {
    const passed = rows.some((record) => record.status === PASSED)
    const inProgress = rows.some((record) => record.status === CURRENT)
    if (passed) completed.push(courseRow(id))
    if (inProgress) current.push(courseRow(id))
    if (passed || inProgress) satisfied.add(id)
    if (passed && inProgress) {
      issues.push(
        `${byId.get(id)?.code ?? id} has both passed and current records; both are shown.`,
      )
    }
  }

  const remaining = courses
    .filter(
      (course) =>
        inCurriculum(course) &&
        course.courseType !== COURSE_TYPES.ELECTIVE &&
        !satisfied.has(String(course._id)),
    )
    .map((course) => courseRow(course._id))
  const electiveCourses = courses.filter(
    (course) => inCurriculum(course) && course.courseType === COURSE_TYPES.ELECTIVE,
  )
  const electiveIds = new Set(electiveCourses.map((course) => String(course._id)))
  const takenElectives = [
    ...new Set(
      [...records]
        .sort(recordOrder)
        .filter((record) => qualifies(record) && electiveIds.has(String(record.course)))
        .map((record) => String(record.course)),
    ),
  ]
  const electiveAssignments = takenElectives
    .slice(0, ELECTIVE_SLOTS.length)
    .map((courseId, index) => ({
      courseId,
      semester: ELECTIVE_SLOTS[index].semester,
      name: ELECTIVE_SLOTS[index].name,
    }))
  for (const row of [...completed, ...current]) {
    row.electiveSlot = electiveAssignments.find((slot) => slot.courseId === row.id) ?? null
  }
  if (hasCurriculum) remaining.push(...ELECTIVE_SLOTS.slice(takenElectives.length))
  else issues.push('Remaining courses are unavailable until a CSEN or DMET major is recorded.')
  if (takenElectives.length > ELECTIVE_SLOTS.length) {
    issues.push(
      'More than four distinct passed/current electives are recorded. All recorded courses are shown; only four curriculum slots are counted.',
    )
  }
  const byTerm = new Map()
  for (const record of records.filter((r) => qualifies(r) && electiveIds.has(String(r.course)))) {
    const term = `${record.academicYear} ${record.season}`
    if (!byTerm.has(term)) byTerm.set(term, new Set())
    byTerm.get(term).add(String(record.course))
  }
  for (const [term, ids] of byTerm) {
    if (ids.size > 2)
      issues.push(`More than two electives are recorded in ${term}. Check the academic records.`)
  }

  const represented = new Set([
    ...completed.map((row) => row.id),
    ...current.map((row) => row.id),
    ...remaining.map((row) => row.id),
  ])
  // Keep unresolved attempts visible without claiming an out-of-plan course is required.
  const otherAttempts = [...attempts.keys()].filter((id) => !represented.has(id)).map(courseRow)
  const order = (a, b) =>
    (a.semester ?? 99) - (b.semester ?? 99) || (a.code ?? a.name).localeCompare(b.code ?? b.name)
  if (student.assignedAdvisor && !advisor)
    issues.push('The assigned advisor record is unavailable.')

  return {
    student: {
      _id: student._id,
      fullName: student.fullName,
      studentId: student.studentId,
      advisor: advisor ? { _id: advisor._id, fullName: advisor.fullName } : null,
      advisorStatus: advisor ? 'assigned' : student.assignedAdvisor ? 'unavailable' : 'unassigned',
      major: student.major ?? null,
      gpa: student.gpa ?? null,
      completedHours: student.completedHours ?? null,
      currentSemester: student.currentSemester ?? null,
    },
    completed: completed.sort(order),
    current: current.sort(order),
    remaining: remaining.sort(order),
    electiveOptions: electiveCourses
      .filter((course) => !satisfied.has(String(course._id)))
      .map((course) => courseRow(course._id))
      .sort(order),
    otherAttempts: otherAttempts.sort(order),
    curriculumAvailable: hasCurriculum,
    issues: [...new Set(issues)],
  }
}

export async function getAcademicHistory(student) {
  const records = await AcademicRecord.find({ student: student._id })
    .select('course academicYear season grade status')
    .lean()
  const courses = await Course.find({
    $or: [
      { 'curriculum.major': student.major },
      { _id: { $in: records.map((record) => record.course).filter(Boolean) } },
    ],
  })
    .select(COURSE_FIELDS)
    .lean()
  const known = new Set(courses.map((course) => String(course._id)))
  const prerequisiteIds = [
    ...new Set(courses.flatMap((course) => (course.prerequisites ?? []).map(String))),
  ].filter((id) => !known.has(id))
  // These extra records supply prerequisite labels only, not another major's plan.
  const prerequisites = prerequisiteIds.length
    ? await Course.find({ _id: { $in: prerequisiteIds } })
        .select('code name')
        .lean()
    : []
  const advisor = student.assignedAdvisor
    ? await User.findById(student.assignedAdvisor).select('fullName').lean()
    : null
  return buildAcademicHistory(student, records, [...courses, ...prerequisites], advisor)
}
