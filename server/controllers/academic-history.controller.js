import mongoose from 'mongoose'
import { ROLES } from '../constants/index.js'
import { User } from '../models/index.js'
import { getAcademicHistory } from '../services/academic-history.service.js'
import AppError from '../utils/app-error.js'
import respond from '../utils/respond.js'

// Owner: Mohy. Req 54 uses the authenticated User, never a browser-supplied role.
export async function academicHistoryStudent(req) {
  const id = req.params.id === 'me' ? req.user._id : req.params.id
  if (!mongoose.isObjectIdOrHexString(id)) throw new AppError(400, 'Invalid student ID')
  if (req.user.role === ROLES.ADVISING_STUDENT && String(id) !== String(req.user._id)) {
    throw new AppError(403, 'You may view only your own academic history')
  }
  const student = await User.findOne({ _id: id, role: ROLES.ADVISING_STUDENT })
    .select('fullName studentId major gpa completedHours currentSemester assignedAdvisor')
    .lean()
  if (!student) throw new AppError(404, 'Advising student not found')
  return student
}

export async function readAcademicHistory(req, res) {
  const student = await academicHistoryStudent(req)
  respond.success(res, { data: await getAcademicHistory(student) })
}
