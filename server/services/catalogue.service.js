import mongoose from 'mongoose'
import Course, { normalizeCourseCode } from '../models/course.model.js'
import { COURSE_TYPES, MAJORS, SEASONS } from '../constants/index.js'
import AppError from '../utils/app-error.js'

export const codeKey = (code) => normalizeCourseCode(code)?.toUpperCase()
const fields = ['code', 'name', 'creditHours', 'lectureHours', 'tutorialHours', 'labHours', 'courseType', 'curriculum', 'offeringSeasons', 'prerequisites']

export function courseValues(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new AppError(400, 'Supply a course object')
  const values = Object.fromEntries(fields.filter((key) => Object.hasOwn(body, key)).map((key) => [key, body[key]]))
  const errors = []
  const invalid = (field, message) => errors.push({ field, message })
  for (const field of ['code', 'name']) {
    if (typeof values[field] !== 'string' || !values[field].trim()) invalid(field, 'Required')
  }
  if (typeof values.code === 'string') values.code = normalizeCourseCode(values.code)
  for (const field of ['creditHours', 'lectureHours', 'tutorialHours', 'labHours']) {
    if (field !== 'creditHours' && values[field] === undefined) continue
    if (typeof values[field] !== 'number' || !Number.isFinite(values[field]) || values[field] < 0) invalid(field, 'Enter a non-negative number')
  }
  if (!Object.values(COURSE_TYPES).includes(values.courseType)) invalid('courseType', 'Select a valid course type')
  if (!Array.isArray(values.curriculum) || !values.curriculum.length) invalid('curriculum', 'Select at least one major')
  else {
    const seen = new Set()
    for (const placement of values.curriculum) {
      if (!placement || ![MAJORS.CSEN, MAJORS.DMET].includes(placement.major) || seen.has(placement.major)) invalid('curriculum', 'Select each valid major once')
      seen.add(placement?.major)
      const semester = placement?.semester
      if (semester != null && (!Number.isInteger(semester) || semester < 1 || semester > 10)) invalid('curriculum', 'Semester must be an integer from 1 to 10')
      if (values.courseType !== COURSE_TYPES.ELECTIVE && semester == null) invalid('curriculum', 'A recommended semester is required for non-elective courses')
    }
  }
  if (!Array.isArray(values.offeringSeasons) || !values.offeringSeasons.length || values.offeringSeasons.some((season) => !Object.values(SEASONS).includes(season)) || new Set(values.offeringSeasons).size !== values.offeringSeasons.length) invalid('offeringSeasons', 'Select one or more distinct offering seasons')
  values.prerequisites ??= []
  if (!Array.isArray(values.prerequisites) || values.prerequisites.some((id) => typeof id !== 'string' || !mongoose.isObjectIdOrHexString(id)) || new Set(values.prerequisites).size !== values.prerequisites.length) invalid('prerequisites', 'Select distinct valid prerequisites')
  if (errors.length) throw new AppError(400, 'Some course fields are invalid', errors)
  return values
}

export async function validateReferences(course, session) {
  const courses = await Course.find().session(session ?? null).lean()
  if (courses.some((existing) => String(existing._id) !== String(course._id) && codeKey(existing.code) === codeKey(course.code))) throw new AppError(409, 'A course with this code already exists', [{ field: 'code', message: 'Already exists' }])
  const graph = new Map(courses.map((existing) => [String(existing._id), existing.prerequisites.map(String)]))
  graph.set(String(course._id), course.prerequisites.map(String))
  checkGraph(graph, String(course._id))
}

export function checkGraph(graph, root) {
  const visiting = new Set()
  const visited = new Set()
  function visit(id) {
    if (visiting.has(id)) throw new AppError(400, 'Prerequisites cannot contain a cycle', [{ field: 'prerequisites', message: 'This selection creates a prerequisite cycle' }])
    if (visited.has(id)) return
    if (!graph.has(id)) throw new AppError(400, 'A prerequisite course does not exist', [{ field: 'prerequisites', message: 'Select existing courses' }])
    visiting.add(id)
    for (const next of graph.get(id)) visit(next)
    visiting.delete(id)
    visited.add(id)
  }
  visit(root)
}

export async function findCourse(id) {
  if (!mongoose.isObjectIdOrHexString(id)) throw new AppError(400, 'Invalid course ID')
  const course = await Course.findById(id)
  if (!course) throw new AppError(404, 'Course not found')
  return course
}
