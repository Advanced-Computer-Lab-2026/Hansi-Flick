import mongoose from 'mongoose'
import { Router } from 'express'
import {
  DAYS,
  PREFERENCE_CATEGORIES,
  ROLES,
  SCHEDULE_STATUS,
  SLOT_CHANGE_STATUS,
  SLOT_TYPES,
} from '../constants/index.js'
import authenticate from '../middleware/authenticate.js'
import requireRole from '../middleware/require-role.js'
import { Preference, SlotChangeRequest, Term, User, Wallet, WalletTransaction } from '../models/index.js'
import { loadSchedule } from '../services/schedules.service.js'
import AppError from '../utils/app-error.js'
import respond from '../utils/respond.js'

// Owner: Galaby (reqs 15, 57, 89). Mounted at /api/me for the logged-in
// advising student's own advisor, preferences and wallet data.
const router = Router()
const ADVISING_STUDENT = [ROLES.ADVISING_STUDENT]

router.use(authenticate, requireRole(...ADVISING_STUDENT))

function termSummary(term, now = new Date()) {
  return {
    _id: term._id,
    academicYear: term.academicYear,
    season: term.season,
    advisingDeadline: term.advisingDeadline,
    editable: now <= term.advisingDeadline,
  }
}

function currentTermOrFail() {
  return Term.findCurrent().then((term) => {
    if (!term) throw new AppError(404, 'No academic term is configured')
    return term
  })
}
// Req 40: an advising student can request a change to one assigned
// lecture, tutorial or lab slot while their schedule is ready for review.
router.post('/slot-change-requests', async (req, res) => {
  const { courseId, slotType, currentSlotId, preferenceNote } = req.body ?? {}

  // Validate the required fields.
  if (
    !courseId ||
    !currentSlotId ||
    !Object.values(SLOT_TYPES).includes(slotType)
  ) {
    throw new AppError(400, 'Choose a valid course, component type and current slot')
  }

  // The preference note is optional, but must be text if supplied.
  if (preferenceNote !== undefined && typeof preferenceNote !== 'string') {
    throw new AppError(400, 'The preference note must be text')
  }

  const note = preferenceNote?.trim()

  if (note && note.length > 500) {
    throw new AppError(400, 'The preference note cannot exceed 500 characters')
  }

  // Resolve the current academic term and check the advising deadline.
  const term = await currentTermOrFail()

  if (new Date() >= term.advisingDeadline) {
    throw new AppError(409, 'The advising deadline has passed')
  }

  // Load only this logged-in student's schedule.
  const schedule = await loadSchedule(req.user._id, term._id)

  if (
    !schedule ||
    schedule.status !== SCHEDULE_STATUS.READY_FOR_STUDENT_REVIEW
  ) {
    throw new AppError(409, 'Your schedule is not ready for student review')
  }

  // Verify that the course belongs to the student's schedule.
  const entry = schedule.entries.find(
    (item) => String(item.course?._id) === String(courseId),
  )

  if (!entry) {
    throw new AppError(400, 'The selected course is not in your schedule')
  }

  // Verify that the selected slot is assigned to this course
  // and matches the requested component type.
  const slot = entry.slots.find(
    (item) =>
      String(item?._id) === String(currentSlotId) &&
      item.slotType === slotType,
  )

  if (!slot) {
    throw new AppError(400, 'The selected slot is not assigned to this course')
  }

  // Create the request. The student cannot change the slot directly.
  const request = await SlotChangeRequest.create({
    student: req.user._id,
    term: term._id,
    schedule: schedule._id,
    course: entry.course._id,
    offering: entry.offering._id,
    slotType,
    currentSlot: slot._id,
    preferenceNote: note || undefined,
    advisor: req.user.assignedAdvisor,
    status: SLOT_CHANGE_STATUS.PENDING,
  })

  respond.success(res, {
    data: request,
    message: 'Slot-change request submitted successfully',
    status: 201,
  })
})
// Req 41: an advising student can view their own slot-change requests.
router.get('/slot-change-requests', async (req, res) => {
  const requests = await SlotChangeRequest.find({
    student: req.user._id,
  })
    .populate('course', 'code name')
    .populate('currentSlot', 'slotType groupNumber meetings')
    .populate('replacementSlot', 'slotType groupNumber meetings')
    .populate('decidedBy', 'fullName role')
    .sort({ createdAt: -1 })
    .lean()

  return respond.success(res, {
    data: requests,
  })
})
// Req 42: an advising student can withdraw their own pending request.
router.patch('/slot-change-requests/:requestId/withdraw', async (req, res) => {
  const { requestId } = req.params

  if (!mongoose.isValidObjectId(requestId)) {
    throw new AppError(400, 'Invalid slot-change request ID')
  }

  const existing = await SlotChangeRequest.findOne({
    _id: requestId,
    student: req.user._id,
  }).select('_id status')

  if (!existing) {
    throw new AppError(404, 'Slot-change request not found')
  }

  if (existing.status !== SLOT_CHANGE_STATUS.PENDING) {
    throw new AppError(409, 'Only pending requests can be withdrawn')
  }

  // Update only if the request is still pending. This prevents a
  // concurrent advisor decision from being overwritten.
  const request = await SlotChangeRequest.findOneAndUpdate(
    {
      _id: requestId,
      student: req.user._id,
      status: SLOT_CHANGE_STATUS.PENDING,
    },
    {
      $set: {
        status: SLOT_CHANGE_STATUS.WITHDRAWN,
      },
      $push: {
        history: {
          status: SLOT_CHANGE_STATUS.WITHDRAWN,
          by: req.user._id,
          at: new Date(),
        },
      },
    },
    { new: true, runValidators: true },
  )

  if (!request) {
    throw new AppError(409, 'This request is no longer pending')
  }

  return respond.success(res, {
    data: request,
    message: 'Slot-change request withdrawn successfully',
  })
})
function normalizePreferencePayload(body = {}) {
  const arrayFields = [
    'preferredDays',
    'avoidedDays',
    'desiredDaysOff',
    'preferredTimeRanges',
    'avoidedTimeRanges',
    'preferredGroups',
    'priorities',
  ]
  const payload = {}
  for (const field of arrayFields) {
    if (body[field] !== undefined) payload[field] = body[field]
  }
  if (body.note !== undefined) payload.note = body.note
  return payload
}

function validatePriorityOrder(priorities) {
  if (!Array.isArray(priorities)) throw new AppError(400, 'Priorities must be an array')
  const values = priorities.filter(Boolean)
  const allowed = new Set(Object.values(PREFERENCE_CATEGORIES))
  if (values.some((value) => !allowed.has(value))) {
    throw new AppError(400, 'Priorities contain an unknown preference category')
  }
  if (new Set(values).size !== values.length) {
    throw new AppError(400, 'Each preference category can be ranked only once')
  }
}

function validateDays(values, field) {
  if (!Array.isArray(values)) throw new AppError(400, `${field} must be an array`)
  if (values.some((value) => !Object.values(DAYS).includes(value))) {
    throw new AppError(400, `${field} contains an unknown day`)
  }
}

// Req 15: an advising student can see only the advisor assigned to their own
// account. The advisor record is retained even if it becomes inactive.
router.get('/advisor', async (req, res) => {
  const advisor = req.user.assignedAdvisor
    ? await User.findById(req.user.assignedAdvisor)
        .select('fullName email role accountStatus')
        .lean()
    : null
  respond.success(res, {
    data: advisor,
    message: advisor ? 'Assigned advisor loaded' : 'No advisor is currently assigned',
  })
})

// Req 57: load the current term's preferences and whether the deadline still
// permits edits. A missing preference is a valid first-use state.
router.get('/preferences', async (req, res) => {
  const term = await currentTermOrFail()
  const preference = await Preference.findOne({ student: req.user._id, term: term._id }).lean()
  respond.success(res, {
    data: { term: termSummary(term), preference },
  })
})

// Req 57: create or update one preference document for the current term.
router.put('/preferences', async (req, res) => {
  const term = await currentTermOrFail()
  if (new Date() > term.advisingDeadline) {
    throw new AppError(409, 'The advising deadline has passed')
  }

  const payload = normalizePreferencePayload(req.body)
  if (payload.preferredDays !== undefined) validateDays(payload.preferredDays, 'preferredDays')
  if (payload.avoidedDays !== undefined) validateDays(payload.avoidedDays, 'avoidedDays')
  if (payload.desiredDaysOff !== undefined) validateDays(payload.desiredDaysOff, 'desiredDaysOff')
  if (payload.priorities !== undefined) validatePriorityOrder(payload.priorities)

  const preference =
    (await Preference.findOne({ student: req.user._id, term: term._id })) ??
    new Preference({ student: req.user._id, term: term._id })
  Object.assign(preference, payload)
  await preference.save()

  respond.success(res, {
    data: { term: termSummary(term), preference },
    message: 'Scheduling preferences saved',
  })
})

// Req 89: wallet balance and immutable transaction history are read together
// so the student can reconcile every resulting balance change.
router.get('/wallet', async (req, res) => {
  const wallet = await Wallet.findOne({ student: req.user._id }).lean()
  if (!wallet) {
    respond.success(res, {
      data: { balance: 0, currency: 'EGP', transactions: [] },
      message: 'Wallet loaded',
    })
    return
  }

  const transactions = await WalletTransaction.find({ wallet: wallet._id })
    .sort({ createdAt: -1 })
    .lean()
  respond.success(res, {
    data: {
      _id: wallet._id,
      balance: wallet.balance,
      currency: wallet.currency,
      transactions,
    },
    message: 'Wallet loaded',
  })
})

export default router
