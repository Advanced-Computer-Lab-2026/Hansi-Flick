import mongoose from 'mongoose'
import { ROLES, STUDENT_ROLES } from '../constants/index.js'
import { AcademicRecord, Preference, Term, User } from '../models/index.js'
import { getMandatoryCourseCandidates } from '../services/student-workspace.service.js'
import AppError from '../utils/app-error.js'
import respond from '../utils/respond.js'

export async function getWorkspaceStudent(req, res) {
  if (!mongoose.isObjectIdOrHexString(req.params.id)) {
    throw new AppError(400, 'Invalid student ID')
  }
  const student = await User.findById(req.params.id).select('fullName studentId role').lean()
  if (!student || !STUDENT_ROLES.includes(student.role)) {
    throw new AppError(404, 'Student not found')
  }

  respond.success(res, { data: { student } })
}

export async function listMandatoryCourseCandidates(req, res) {
  if (!mongoose.isObjectIdOrHexString(req.params.id)) {
    throw new AppError(400, 'Invalid student ID')
  }
  const student = await User.findById(req.params.id).select('fullName studentId role').lean()
  if (!student || student.role !== ROLES.ADVISING_STUDENT) {
    throw new AppError(404, 'Advising student not found')
  }

  // All attempts are needed: a passed retake resolves earlier failures.
  const records = await AcademicRecord.find({ student: student._id })
    .select('course academicYear season status grade')
    .populate('course', 'code name creditHours')
    .sort({ academicYear: -1, _id: 1 })
    .lean()

  respond.success(res, {
    data: {
      student,
      candidates: getMandatoryCourseCandidates(records),
      // No approval model exists in this base. Do not imply waivers were checked.
      approvedRemovalsChecked: false,
    },
  })
}

// Req 58 reads the same per-term document that req 57 updates in place.
// An absent document is a valid empty state, not a prerequisite for scheduling.
export async function getSchedulingPreferences(req, res) {
  if (!mongoose.isObjectIdOrHexString(req.params.id)) {
    throw new AppError(400, 'Invalid student ID')
  }
  const student = await User.findById(req.params.id).select('fullName studentId role').lean()
  if (!student || student.role !== ROLES.ADVISING_STUDENT) {
    throw new AppError(404, 'Advising student not found')
  }

  const termId = req.query.term
  if (termId !== undefined && !mongoose.isObjectIdOrHexString(termId)) {
    throw new AppError(400, 'Invalid term ID')
  }
  const term = termId ? await Term.findById(termId) : await Term.findCurrent()
  if (!term) throw new AppError(404, 'No academic term is configured')

  const preference = await Preference.findOne({ student: student._id, term: term._id })
    .select(
      'preferredDays avoidedDays desiredDaysOff preferredTimeRanges avoidedTimeRanges preferredGroups priorities note updatedAt',
    )
    .lean()
  respond.success(res, {
    data: {
      term: { _id: term._id, academicYear: term.academicYear, season: term.season },
      preference,
    },
  })
}
