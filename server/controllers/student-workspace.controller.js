import mongoose from 'mongoose'
import { ROLES, STUDENT_ROLES } from '../constants/index.js'
import { AcademicRecord, Preference, Term, User } from '../models/index.js'
import { getMandatoryCourseCandidates } from '../services/student-workspace.service.js'
import AppError from '../utils/app-error.js'
import respond from '../utils/respond.js'
// Req 59 (Mohy): start
import { Course } from '../models/index.js'
import {
  ENGLISH_COURSE_CODES,
  getAdvisingReasons,
  getAllowance,
  getBachelorEligibility,
  getProbation,
} from '../services/advising-details.service.js'
import { getWorkflowStatus } from '../services/workflow.service.js'
// Req 59 (Mohy): end
// Req 69 (Mohy)
import { REQUEST_DECISION } from '../constants/index.js'
import { MandatoryRemovalRequest } from '../models/index.js'
// End Req 69 (Mohy)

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

  // Req 69 (Mohy)
  // An approved removal request for the current term ends the obligation (req 61 row:
  // "mandatory unless an approved removal applies"). With no term configured there is
  // no term to check, so nothing is excluded.
  const term = await Term.findCurrent()
  const approved = term
    ? await MandatoryRemovalRequest.find({
        student: student._id,
        term: term._id,
        status: REQUEST_DECISION.APPROVED,
      })
        .select('course')
        .lean()
    : []
  const removedCourses = new Set(approved.map((removal) => String(removal.course)))
  respond.success(res, {
    data: {
      student,
      candidates: getMandatoryCourseCandidates(records).filter(
        (candidate) => !removedCourses.has(String(candidate.course._id)),
      ),
      approvedRemovalsChecked: true,
    },
  })
  // End Req 69 (Mohy)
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

// Req 59 (Mohy): start
// The rules are in advising-details.service.js and the status is exactly what
// getWorkflowStatus returns. The response is built field by field, so nothing else
// on the student can reach it.
export async function getAdvisingDetails(req, res) {
  if (!mongoose.isObjectIdOrHexString(req.params.id)) {
    throw new AppError(400, 'Invalid student ID')
  }
  const student = await User.findById(req.params.id)
    .select('fullName studentId role major currentSemester gpa advisingReasons updatedAt')
    .lean()
  if (!student || student.role !== ROLES.ADVISING_STUDENT) {
    throw new AppError(404, 'Advising student not found')
  }

  const [records, courses, workflow] = await Promise.all([
    AcademicRecord.find({ student: student._id }).select('course status').lean(),
    Course.find({
      $or: [{ 'curriculum.major': student.major }, { code: { $in: ENGLISH_COURSE_CODES } }],
    })
      .select('code name curriculum')
      .lean(),
    getWorkflowStatus(student),
  ])
  const { probation, note: probationNote } = getProbation(student.currentSemester, student.gpa)

  respond.success(res, {
    data: {
      student: {
        _id: student._id,
        fullName: student.fullName,
        studentId: student.studentId,
        major: student.major,
        currentSemester: student.currentSemester,
        gpa: student.gpa ?? null,
      },
      advisingReasons: getAdvisingReasons(student),
      probation,
      probationNote,
      allowance: getAllowance(student.currentSemester, student.gpa),
      workflow,
      bachelorEligibility: getBachelorEligibility({ major: student.major, records, courses }),
    },
  })
}
// Req 59 (Mohy): end
