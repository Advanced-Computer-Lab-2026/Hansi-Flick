import { Router } from 'express'
import { DAY_LABELS, DAYS, PREFERENCE_CATEGORIES, ROLES } from '../constants/index.js'
import authenticate from '../middleware/authenticate.js'
import requireRole from '../middleware/require-role.js'
import { Preference, Term, User, Wallet, WalletTransaction } from '../models/index.js'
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
  // Req 57: a day can't be both wanted and avoided (avoided and day off agree, so both is fine).
  const preferred = new Set(preference.preferredDays ?? [])
  const clash = (days) => (days ?? []).filter((day) => preferred.has(day))
  const avoided = clash(preference.avoidedDays)
  const daysOff = clash(preference.desiredDaysOff)
  if (avoided.length || daysOff.length) {
    const names = (days) => days.map((day) => DAY_LABELS[day] ?? day).join(', ')
    throw new AppError(400, 'A preferred day cannot also be avoided or a day off', [
      ...(avoided.length
        ? [{ field: 'avoidedDays', message: `${names(avoided)} is also a preferred day` }]
        : []),
      ...(daysOff.length
        ? [{ field: 'desiredDaysOff', message: `${names(daysOff)} is also a preferred day` }]
        : []),
    ])
  }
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
