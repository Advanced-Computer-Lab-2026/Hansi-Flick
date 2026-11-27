import { Router } from 'express'
import { ROLES, SLOT_CHANGE_STATUS } from '../constants/index.js'
import { SlotChangeRequest } from '../models/index.js'
import authenticate from '../middleware/authenticate.js'
import requireRole from '../middleware/require-role.js'
import AppError from '../utils/app-error.js'
import respond from '../utils/respond.js'

const router = Router()
const REVIEWERS = [ROLES.ADVISOR, ROLES.COORDINATOR]

function parseDate(value, field) {
  if (!value) return undefined
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) throw new AppError(400, `${field} must be a valid date`)
  return date
}

function dateRange(query) {
  const from = parseDate(query.submittedFrom, 'submittedFrom')
  const to = parseDate(query.submittedTo, 'submittedTo')
  if (to) to.setHours(23, 59, 59, 999)
  return { ...(from && { $gte: from }), ...(to && { $lte: to }) }
}

function summary(request) {
  return {
    _id: request._id,
    status: request.status,
    submittedAt: request.submittedAt ?? request.createdAt,
    decidedAt: request.decidedAt,
    preferenceNote: request.preferenceNote,
    responseNote: request.responseNote,
    slotType: request.slotType,
    student: request.student,
    advisor: request.advisor,
    course: request.course,
    currentSlot: request.currentSlot,
    replacementSlot: request.replacementSlot,
    pairedCurrentSlot: request.pairedCurrentSlot,
    pairedReplacementSlot: request.pairedReplacementSlot,
    schedule: request.schedule,
  }
}

async function visibleRequestFilter(req, query) {
  const filter = {}
  if (query.status) {
    if (!Object.values(SLOT_CHANGE_STATUS).includes(query.status)) {
      throw new AppError(400, `Unknown request status: ${query.status}`)
    }
    filter.status = query.status
  }
  if (req.user.role === ROLES.ADVISOR) {
    filter.advisor = req.user._id
  } else if (query.advisor) {
    filter.advisor = query.advisor
  }
  const range = dateRange(query)
  if (Object.keys(range).length) filter.createdAt = range

  const requests = await SlotChangeRequest.find(filter)
    .populate('student', 'fullName email studentId assignedAdvisor')
    .populate('advisor', 'fullName email role')
    .populate('course', 'code name creditHours')
    .populate('currentSlot', 'slotType groupNumber meetings room maxCapacity assignedCount')
    .populate('replacementSlot', 'slotType groupNumber meetings room maxCapacity assignedCount')
    .populate(
      'pairedCurrentSlot pairedReplacementSlot',
      'slotType groupNumber meetings room maxCapacity assignedCount',
    )
    .populate('schedule', 'status version term')
    .sort({ createdAt: -1 })
    .lean()

  const search = String(query.search ?? '')
    .trim()
    .toLowerCase()
  const courseCode = String(query.course ?? '')
    .trim()
    .toLowerCase()
  return requests.filter((request) => {
    if (courseCode && request.course?.code?.toLowerCase() !== courseCode) return false
    if (!search) return true
    return [
      request.student?.studentId,
      request.student?.fullName,
      request.student?.email,
      request.course?.code,
    ]
      .filter(Boolean)
      .some((value) => String(value).toLowerCase().includes(search))
  })
}

// Req 43-46: reviewers can list, search and filter only the requests they are
// allowed to see. Advisors are restricted to assigned advising students.
router.get('/', authenticate, requireRole(...REVIEWERS), async (req, res) => {
  const requests = await visibleRequestFilter(req, req.query)
  respond.success(res, { data: requests.map(summary) })
})

// Req 46: a selected request opens with its current and replacement-slot data.
router.get('/:id', authenticate, requireRole(...REVIEWERS), async (req, res) => {
  const requests = await visibleRequestFilter(req, {})
  const request = requests.find((item) => String(item._id) === req.params.id)
  if (!request) throw new AppError(404, 'Slot-change request not found')
  respond.success(res, { data: summary(request) })
})

export default router
