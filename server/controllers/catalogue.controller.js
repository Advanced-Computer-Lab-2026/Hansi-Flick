import {
  AcademicRecord,
  CourseOffering,
  GraduationPlan,
  ExitExamRequest,
  ScheduleTemplate,
  StudentSchedule,
} from '../models/index.js'
import AppError from '../utils/app-error.js'
import Course from '../models/course.model.js'
import {
  courseValues,
  validateReferences,
  findCourse,
  prepareImport,
  importCourses,
} from '../services/catalogue.service.js'
import respond from '../utils/respond.js'

export async function createCourse(req, res) {
  const course = new Course(courseValues(req.body))
  await validateReferences(course)
  await course.save()
  respond.success(res, { data: course, message: 'Course created', status: 201 })
}

export async function listCourses(_req, res) {
  const courses = await Course.find()
    .sort({ code: 1 })
    .populate('prerequisites', 'code name')
    .lean()
  respond.success(res, { data: courses })
}

export async function getCourse(req, res) {
  const course = await findCourse(req.params.id)
  await course.populate('prerequisites', 'code name')
  respond.success(res, { data: course })
}

export async function updateCourse(req, res) {
  const course = await findCourse(req.params.id)
  course.set(
    courseValues({
      ...course.toObject(),
      prerequisites: course.prerequisites.map(String),
      ...req.body,
    }),
  )
  await validateReferences(course)
  await course.save()
  respond.success(res, { data: course, message: 'Course updated' })
}

export async function deleteCourse(req, res) {
  const course = await findCourse(req.params.id)
  const checks = [
    [CourseOffering, { course: course._id }, 'course offerings'],
    [GraduationPlan, { 'placements.course': course._id }, 'graduation plans'],
    [ExitExamRequest, { course: course._id }, 'exit-exam requests'],
    [AcademicRecord, { course: course._id }, 'academic records'],
    [ScheduleTemplate, { 'entries.course': course._id }, 'schedule templates'],
    [StudentSchedule, { 'entries.course': course._id }, 'student schedules'],
    [Course, { prerequisites: course._id }, 'other courses’ prerequisites'],
  ]
  const references = await Promise.all(
    checks.map(async ([model, query, label]) => ((await model.exists(query)) ? label : null)),
  )
  const blockers = references.filter(Boolean)
  if (blockers.length)
    throw new AppError(
      409,
      `Cannot delete this course because it is used by ${blockers.join(', ')}. Remove those references first.`,
    )
  await course.deleteOne()
  respond.success(res, { message: 'Course deleted' })
}

export async function previewCsv(req, res) {
  const candidates = await prepareImport(req.body?.csv)
  respond.success(res, {
    data: candidates.map(({ row, candidate, current }) => ({
      row,
      code: candidate.code,
      name: candidate.name,
      action: current ? 'Update' : 'Create',
    })),
  })
}

export async function importCsv(req, res) {
  const result = await importCourses(req.body?.csv)
  respond.success(res, { data: result, message: 'CSV imported' })
}
