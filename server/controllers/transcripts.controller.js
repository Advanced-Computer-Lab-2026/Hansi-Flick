import mongoose from 'mongoose'
import { ROLES } from '../constants/index.js'
import { User } from '../models/index.js'
import {
  getTranscript,
  getTranscriptYears,
  isAcademicYear,
} from '../services/transcripts.service.js'
import AppError from '../utils/app-error.js'
import respond from '../utils/respond.js'

async function transcriptStudent(req) {
  const id = req.params.id === 'me' ? req.user._id : req.params.id
  if (!mongoose.isObjectIdOrHexString(id)) throw new AppError(400, 'Invalid student ID')
  if (req.user.role === ROLES.ADVISING_STUDENT && String(id) !== String(req.user._id)) {
    throw new AppError(403, 'You may view only your own transcript')
  }
  const student = await User.findById(id).select('fullName studentId role').lean()
  if (!student || student.role !== ROLES.ADVISING_STUDENT) {
    throw new AppError(404, 'Advising student not found')
  }
  return student
}

export async function listTranscriptYears(req, res) {
  const student = await transcriptStudent(req)
  respond.success(res, { data: await getTranscriptYears(student) })
}

export async function readTranscript(req, res) {
  const student = await transcriptStudent(req)
  if (!isAcademicYear(req.query.academicYear)) {
    throw new AppError(400, 'Academic year must be consecutive years in YYYY/YYYY format')
  }
  respond.success(res, { data: await getTranscript(student, req.query.academicYear) })
}
