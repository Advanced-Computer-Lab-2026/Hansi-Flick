import mongoose from 'mongoose'
import Course, { normalizeCourseCode } from '../models/course.model.js'
import { COURSE_TYPES, MAJORS, SEASONS, FACULTIES } from '../constants/index.js'
import AppError from '../utils/app-error.js'

export const codeKey = (code) => normalizeCourseCode(code)?.toUpperCase()
const fields = [
  'code',
  'name',
  'creditHours',
  'lectureHours',
  'tutorialHours',
  'labHours',
  'courseType',
  'curriculum',
  'offeringSeasons',
  'prerequisites',
]

export function courseValues(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body))
    throw new AppError(400, 'Supply a course object')
  const values = Object.fromEntries(
    fields.filter((key) => Object.hasOwn(body, key)).map((key) => [key, body[key]]),
  )
  const errors = []
  const invalid = (field, message) => errors.push({ field, message })
  for (const field of ['code', 'name']) {
    if (typeof values[field] !== 'string' || !values[field].trim()) invalid(field, 'Required')
  }
  if (typeof values.code === 'string') values.code = normalizeCourseCode(values.code)
  for (const field of ['creditHours', 'lectureHours', 'tutorialHours', 'labHours']) {
    if (field !== 'creditHours' && values[field] === undefined) continue
    if (typeof values[field] !== 'number' || !Number.isFinite(values[field]) || values[field] < 0)
      invalid(field, 'Enter a non-negative number')
  }
  if (!Object.values(COURSE_TYPES).includes(values.courseType))
    invalid('courseType', 'Select a valid course type')
  if (!Array.isArray(values.curriculum) || !values.curriculum.length)
    invalid('curriculum', 'Select at least one major')
  else {
    const seen = new Set()
    for (const placement of values.curriculum) {
      if (
        !placement ||
        ![MAJORS.CSEN, MAJORS.DMET].includes(placement.major) ||
        seen.has(placement.major)
      )
        invalid('curriculum', 'Select each valid major once')
      seen.add(placement?.major)
      const semester = placement?.semester
      if (semester != null && (!Number.isInteger(semester) || semester < 1 || semester > 10))
        invalid('curriculum', 'Semester must be an integer from 1 to 10')
      if (values.courseType !== COURSE_TYPES.ELECTIVE && semester == null)
        invalid('curriculum', 'A recommended semester is required for non-elective courses')
    }
  }
  if (
    !Array.isArray(values.offeringSeasons) ||
    !values.offeringSeasons.length ||
    values.offeringSeasons.some((season) => !Object.values(SEASONS).includes(season)) ||
    new Set(values.offeringSeasons).size !== values.offeringSeasons.length
  )
    invalid('offeringSeasons', 'Select one or more distinct offering seasons')
  values.prerequisites ??= []
  if (
    !Array.isArray(values.prerequisites) ||
    values.prerequisites.some(
      (id) => typeof id !== 'string' || !mongoose.isObjectIdOrHexString(id),
    ) ||
    new Set(values.prerequisites).size !== values.prerequisites.length
  )
    invalid('prerequisites', 'Select distinct valid prerequisites')
  if (errors.length) throw new AppError(400, 'Some course fields are invalid', errors)
  return values
}

export async function validateReferences(course, session) {
  const courses = await Course.find()
    .session(session ?? null)
    .lean()
  if (
    courses.some(
      (existing) =>
        String(existing._id) !== String(course._id) &&
        codeKey(existing.code) === codeKey(course.code),
    )
  )
    throw new AppError(409, 'A course with this code already exists', [
      { field: 'code', message: 'Already exists' },
    ])
  const graph = new Map(
    courses.map((existing) => [String(existing._id), existing.prerequisites.map(String)]),
  )
  graph.set(String(course._id), course.prerequisites.map(String))
  checkGraph(graph, String(course._id))
}

export function checkGraph(graph, root) {
  const visiting = new Set()
  const visited = new Set()
  function visit(id) {
    if (visiting.has(id))
      throw new AppError(400, 'Prerequisites cannot contain a cycle', [
        { field: 'prerequisites', message: 'This selection creates a prerequisite cycle' },
      ])
    if (visited.has(id)) return
    if (!graph.has(id))
      throw new AppError(400, 'A prerequisite course does not exist', [
        { field: 'prerequisites', message: 'Select existing courses' },
      ])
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

// CSV stays below Express's shared JSON limit, without changing shared config.
export const csvColumns = [
  'code',
  'name',
  'creditHours',
  'courseType',
  'faculty',
  'major',
  'recommendedSemester',
  'offeringSeasons',
  'prerequisites',
]
const optionalColumns = ['lectureHours', 'tutorialHours', 'labHours']

export function parseCsv(text) {
  if (typeof text !== 'string' || !text.trim())
    throw new AppError(400, 'Choose a non-empty CSV file')
  if (Buffer.byteLength(text, 'utf8') > 50000)
    throw new AppError(400, 'CSV files must be 50 KB or smaller')
  text = text.replace(/^\uFEFF/, '')
  const rows = []
  let cells = [],
    cell = '',
    quoted = false,
    closed = false,
    line = 1,
    start = 1
  const fail = () => {
    throw new AppError(400, 'Malformed CSV', [
      { row: start, message: 'Invalid quoting in CSV row' },
    ])
  }
  const finishCell = () => {
    cells.push(cell.trim())
    cell = ''
    closed = false
  }
  const finishRow = () => {
    finishCell()
    if (cells.some(Boolean)) rows.push({ row: start, cells })
    cells = []
    start = line + 1
  }
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"'
          i++
        } else {
          quoted = false
          closed = true
        }
      } else {
        cell += ch
        if (ch === '\n') line++
      }
    } else if (ch === ',') finishCell()
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      finishRow()
      line++
    } else if (ch === '"') {
      if (cell || closed) fail()
      quoted = true
    } else {
      if (closed && ch.trim()) fail()
      if (!closed) cell += ch
    }
  }
  if (quoted) fail()
  if (cell || cells.length || closed) finishRow()
  if (rows.length < 2) throw new AppError(400, 'CSV must include a header and at least one course')
  const header = rows.shift().cells
  const missing = csvColumns.filter((name) => !header.includes(name))
  if (
    missing.length ||
    new Set(header).size !== header.length ||
    header.some((name) => ![...csvColumns, ...optionalColumns].includes(name))
  )
    throw new AppError(
      400,
      `Use the template headers. Missing: ${missing.join(', ') || 'none'}. Duplicate or unknown columns are not allowed.`,
    )
  if (rows.length > 500) throw new AppError(400, 'Import at most 500 courses at a time')
  return rows.map(({ row, cells }) => ({
    row,
    values: Object.fromEntries(header.map((name, index) => [name, cells[index] ?? ''])),
    columnError: cells.length !== header.length,
  }))
}

const splitList = (value) => (value ? value.split(';').map((part) => part.trim()) : [])

export async function prepareImport(csv, session) {
  const rows = parseCsv(csv)
  const existing = await Course.find().session(session ?? null)
  const byCode = new Map(existing.map((course) => [codeKey(course.code), course]))
  const ids = new Map(existing.map((course) => [codeKey(course.code), course._id]))
  const seen = new Set()
  const errors = []
  for (const { row, values, columnError } of rows) {
    const key = codeKey(values.code)
    if (columnError) errors.push({ row, message: 'The number of values does not match the header' })
    if (!key) errors.push({ row, field: 'code', message: 'Course code is required' })
    if (seen.has(key))
      errors.push({
        row,
        field: 'code',
        message: 'Course code appears more than once in this file',
      })
    seen.add(key)
    if (!ids.has(key)) ids.set(key, new mongoose.Types.ObjectId())
  }
  const candidates = []
  for (const { row, values } of rows) {
    try {
      if (values.faculty !== FACULTIES.MET) throw new AppError(400, 'Faculty must be MET')
      const majors = splitList(values.major)
      const semesters = values.recommendedSemester.split(';').map((value) => value.trim())
      if (semesters.length !== 1 && semesters.length !== majors.length)
        throw new AppError(
          400,
          'Supply one semester for all majors, or one per major in the same order',
        )
      const prerequisites = splitList(values.prerequisites).map((code) => {
        const id = ids.get(codeKey(code))
        if (!id) throw new AppError(400, `Unknown prerequisite: ${code}`)
        return String(id)
      })
      const current = byCode.get(codeKey(values.code))
      const body = {
        code: current?.code ?? values.code,
        name: values.name,
        creditHours: values.creditHours === '' ? NaN : Number(values.creditHours),
        courseType: values.courseType,
        curriculum: majors.map((major, index) => ({
          major,
          semester:
            (semesters.length === 1 ? semesters[0] : semesters[index]) === ''
              ? null
              : Number(semesters.length === 1 ? semesters[0] : semesters[index]),
        })),
        offeringSeasons: splitList(values.offeringSeasons),
        prerequisites,
      }
      for (const field of optionalColumns)
        if (Object.hasOwn(values, field))
          body[field] = values[field] === '' ? NaN : Number(values[field])
      const validated = courseValues(body)
      const candidate = new Course({
        ...(current?.toObject() ?? {}),
        ...validated,
        _id: ids.get(codeKey(values.code)),
      })
      await candidate.validate()
      candidates.push({ row, values: validated, candidate, current })
    } catch (error) {
      if (!(error instanceof AppError) && !(error instanceof mongoose.Error.ValidationError))
        throw error
      const details =
        error.errors && Array.isArray(error.errors) && error.errors.length
          ? error.errors
          : [{ message: error.message }]
      errors.push(...details.map((detail) => ({ row, ...detail })))
    }
  }
  const graph = new Map(
    existing.map((course) => [String(course._id), course.prerequisites.map(String)]),
  )
  for (const { candidate } of candidates)
    graph.set(String(candidate._id), candidate.prerequisites.map(String))
  for (const { candidate, row } of candidates) {
    try {
      checkGraph(graph, String(candidate._id))
    } catch (error) {
      errors.push({ row, field: 'prerequisites', message: error.message })
    }
  }
  if (errors.length)
    throw new AppError(400, 'No courses imported. Correct the CSV errors and try again.', errors)
  return candidates
}

export async function importCourses(csv) {
  // Revalidation and all writes share one transaction: failures roll back every row.
  return mongoose.connection.transaction(async (session) => {
    const candidates = await prepareImport(csv, session)
    for (const { current, candidate, values } of candidates) {
      if (current) {
        current.set(values)
        await current.save({ session })
      } else await candidate.save({ session })
    }
    return {
      created: candidates.filter((item) => !item.current).length,
      updated: candidates.filter((item) => item.current).length,
    }
  })
}
