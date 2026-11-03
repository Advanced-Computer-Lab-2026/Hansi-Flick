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
import { generateTranscriptPdf } from '../services/transcript-pdf.service.js'
import { transcriptFilename } from '../services/transcript-format.js'

async function transcriptStudent(req) {
  const id = req.params.id === 'me' ? req.user._id : req.params.id
  if (!mongoose.isObjectIdOrHexString(id)) throw new AppError(400, 'Invalid student ID')
  if (req.user.role === ROLES.ADVISING_STUDENT && String(id) !== String(req.user._id)) {
    throw new AppError(403, 'You may view only your own transcript')
  }
  const student = await User.findById(id).select('fullName studentId role major faculty gpa').lean()
  // Advisors see advising students only (reqs 55, 56). The product manager asked that
  // the Coordinator can also open normal students' transcripts.
  const viewable =
    student?.role === ROLES.ADVISING_STUDENT ||
    (student?.role === ROLES.NORMAL_STUDENT && req.user.role === ROLES.COORDINATOR)
  if (!viewable) throw new AppError(404, 'Student transcript not found')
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

export async function downloadTranscript(req, res) {
  const student = await transcriptStudent(req)
  if (!isAcademicYear(req.query.academicYear)) {
    throw new AppError(400, 'Academic year must be consecutive years in YYYY/YYYY format')
  }
  if (typeof req.query.revision !== 'string' || !/^[a-f0-9]{64}$/.test(req.query.revision)) {
    throw new AppError(400, 'Load the transcript before downloading its PDF')
  }
  const transcript = await getTranscript(student, req.query.academicYear)
  if (transcript.revision !== req.query.revision) {
    throw new AppError(409, 'The transcript has changed. Refresh it before downloading')
  }
  if (!transcript.records.length) {
    throw new AppError(422, 'There are no academic records for this year to export')
  }
  const buffer = await generateTranscriptPdf(transcript)
  respond.attachment(res, {
    buffer,
    filename: transcriptFilename(transcript),
    contentType: 'application/pdf',
  })
}
