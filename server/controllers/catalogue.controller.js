import Course from '../models/course.model.js'
import { courseValues, validateReferences } from '../services/catalogue.service.js'
import respond from '../utils/respond.js'

export async function createCourse(req, res) {
  const course = new Course(courseValues(req.body))
  await validateReferences(course)
  await course.save()
  respond.success(res, { data: course, message: 'Course created', status: 201 })
}
