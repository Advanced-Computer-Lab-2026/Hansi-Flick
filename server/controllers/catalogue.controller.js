import Course from '../models/course.model.js'
import { courseValues, validateReferences, findCourse } from '../services/catalogue.service.js'
import respond from '../utils/respond.js'

export async function createCourse(req, res) {
  const course = new Course(courseValues(req.body))
  await validateReferences(course)
  await course.save()
  respond.success(res, { data: course, message: 'Course created', status: 201 })
}

export async function listCourses(_req, res) {
  const courses = await Course.find().sort({ code: 1 }).populate('prerequisites', 'code name').lean()
  respond.success(res, { data: courses })
}

export async function getCourse(req, res) {
  const course = await findCourse(req.params.id)
  await course.populate('prerequisites', 'code name')
  respond.success(res, { data: course })
}

export async function updateCourse(req, res) {
  const course = await findCourse(req.params.id)
  course.set(courseValues({ ...course.toObject(), prerequisites: course.prerequisites.map(String), ...req.body }))
  await validateReferences(course)
  await course.save()
  respond.success(res, { data: course, message: 'Course updated' })
}
