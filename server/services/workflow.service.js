import {
  ADVISING_WORKFLOW_STATUS as ADVISING,
  EXTRA_HOURS_DECISION,
  NORMAL_WORKFLOW_STATUS as NORMAL,
  REQUEST_DECISION,
  ROLES,
  SCHEDULE_STATUS,
  SETTLEMENT_STATUS,
  SLOT_CHANGE_STATUS,
  SWAP_REQUEST_STATUS,
} from '../constants/index.js'
import {
  ExtraHoursRequest,
  MandatoryRemovalRequest,
  SlotChangeRequest,
  StudentSchedule,
  SwapRequest,
  Term,
} from '../models/index.js'

const idOf = (value) => String(value?._id ?? value)
const timestamp = (value) => (value ? new Date(value).getTime() : 0)

const swapStatuses = {
  [SWAP_REQUEST_STATUS.OPEN]: NORMAL.SWAP_REQUEST_OPEN,
  [SWAP_REQUEST_STATUS.COMPLETED]: NORMAL.SWAP_COMPLETED,
  [SWAP_REQUEST_STATUS.WITHDRAWN]: NORMAL.SWAP_WITHDRAWN,
  [SWAP_REQUEST_STATUS.EXPIRED]: NORMAL.SWAP_EXPIRED,
}

function normalStatus(student, schedule, swaps) {
  const open = swaps.find((request) => request.status === SWAP_REQUEST_STATUS.OPEN)
  const completedAsPartner = swaps.find(
    (request) =>
      request.status === SWAP_REQUEST_STATUS.COMPLETED && idOf(request.student) !== idOf(student),
  )
  const latest = swaps[0]
  // A partner's existing open request is withdrawn automatically when they swap.
  // A request created after that swap can start a new workflow.
  const swap =
    open ??
    (completedAsPartner &&
    timestamp(completedAsPartner.decidedAt ?? completedAsPartner.updatedAt) >=
      timestamp(latest.createdAt)
      ? completedAsPartner
      : latest)
  if (swap) {
    return {
      status: swapStatuses[swap.status],
      blockingStep: swap.status === SWAP_REQUEST_STATUS.OPEN ? 'Matching student' : null,
    }
  }
  return {
    status: NORMAL.SCHEDULE_ASSIGNED,
    blockingStep:
      schedule?.status === SCHEDULE_STATUS.PROCESSED ? null : 'Schedule assignment pending',
  }
}

function advisingStatus(schedule, { slotChanges, removals, extraHours, term }, now) {
  if (schedule?.status === SCHEDULE_STATUS.PROCESSED) {
    return { status: ADVISING.PROCESSED, blockingStep: null }
  }
  if (slotChanges.some((request) => request.status === SLOT_CHANGE_STATUS.PENDING)) {
    return { status: ADVISING.CHANGE_REQUEST_PENDING, blockingStep: 'Slot-change decision' }
  }
  if (
    removals.some((request) => request.status === REQUEST_DECISION.PENDING) ||
    extraHours.some((request) => request.decision === EXTRA_HOURS_DECISION.PENDING)
  ) {
    return { status: ADVISING.PENDING_APPROVAL, blockingStep: 'Coordinator approval' }
  }
  const approved = extraHours.filter(
    (request) => request.decision === EXTRA_HOURS_DECISION.APPROVED,
  )
  if (
    approved.some((request) =>
      [SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE, SETTLEMENT_STATUS.FAILED].includes(
        request.settlementStatus,
      ),
    )
  ) {
    return { status: ADVISING.AWAITING_PAYMENT_CHOICE, blockingStep: 'Confirm extra-hours payment' }
  }
  if (!schedule) return { status: ADVISING.NOT_STARTED, blockingStep: 'Advisor schedule draft' }
  if (schedule.reopenedAt) {
    return { status: ADVISING.REOPENED, blockingStep: 'Reopened schedule review' }
  }
  const underReview = schedule.status === SCHEDULE_STATUS.READY_FOR_STUDENT_REVIEW
  if (
    approved.some(
      (request) => request.settlementStatus === SETTLEMENT_STATUS.DEFERRED_TO_NEXT_INSTALLMENT,
    )
  ) {
    return {
      status: ADVISING.DEFERRED_TO_NEXT_INSTALLMENT,
      blockingStep: underReview ? 'Process schedule' : 'Complete schedule draft',
    }
  }
  if (!underReview) return { status: ADVISING.DRAFT, blockingStep: 'Complete schedule draft' }

  // Review has no confirmation action. Closing the review window, resolving a
  // slot change in this review cycle, or settling required payment can advance it.
  const reviewed =
    (term?.advisingDeadline && now >= timestamp(term.advisingDeadline)) ||
    slotChanges.some(
      (request) =>
        [SLOT_CHANGE_STATUS.APPROVED, SLOT_CHANGE_STATUS.REJECTED].includes(request.status) &&
        request.decidedAt &&
        timestamp(request.decidedAt) >= timestamp(schedule.readyForReviewAt),
    ) ||
    approved.some(
      (request) =>
        request.settlementStatus === SETTLEMENT_STATUS.PAID &&
        request.updatedAt &&
        timestamp(request.updatedAt) >= timestamp(schedule.readyForReviewAt),
    )
  return reviewed
    ? { status: ADVISING.READY_TO_PROCESS, blockingStep: 'Process schedule' }
    : { status: ADVISING.READY_FOR_STUDENT_REVIEW, blockingStep: 'Student review' }
}

// Req 52: kinds of request still waiting for an advising student, for list filters.
export const PENDING_REQUEST_TYPES = Object.freeze({
  SLOT_CHANGE: 'slotChange',
  EXTRA_HOURS: 'extraHours',
  MANDATORY_REMOVAL: 'mandatoryRemoval',
  PAYMENT_CHOICE: 'paymentChoice',
  EXIT_EXAM: 'exitExam',
})

// Uses the same activity as deriveWorkflowStatus (from loadWorkflowActivity).
export function pendingRequestTypes({ slotChanges = [], removals = [], extraHours = [] } = {}) {
  const types = []
  if (slotChanges.some((request) => request.status === SLOT_CHANGE_STATUS.PENDING))
    types.push(PENDING_REQUEST_TYPES.SLOT_CHANGE)
  if (extraHours.some((request) => request.decision === EXTRA_HOURS_DECISION.PENDING))
    types.push(PENDING_REQUEST_TYPES.EXTRA_HOURS)
  if (removals.some((request) => request.status === REQUEST_DECISION.PENDING))
    types.push(PENDING_REQUEST_TYPES.MANDATORY_REMOVAL)
  if (
    extraHours.some(
      (request) =>
        request.decision === EXTRA_HOURS_DECISION.APPROVED &&
        [SETTLEMENT_STATUS.AWAITING_PAYMENT_CHOICE, SETTLEMENT_STATUS.FAILED].includes(
          request.settlementStatus,
        ),
    )
  )
    types.push(PENDING_REQUEST_TYPES.PAYMENT_CHOICE)
  return types
}

export function deriveWorkflowStatus(student, schedule, activity = {}, now = Date.now()) {
  const { swaps = [], slotChanges = [], removals = [], extraHours = [], term } = activity
  const result =
    student.role === ROLES.NORMAL_STUDENT
      ? normalStatus(student, schedule, swaps)
      : advisingStatus(schedule, { slotChanges, removals, extraHours, term }, now)
  const latest = Math.max(
    timestamp(
      schedule?.updatedAt ??
        schedule?.processedAt ??
        schedule?.readyForReviewAt ??
        schedule?.reopenedAt,
    ),
    ...[...swaps, ...slotChanges, ...removals, ...extraHours].map((request) =>
      timestamp(request.updatedAt ?? request.decidedAt ?? request.createdAt),
    ),
  )
  return { ...result, updatedAt: latest ? new Date(latest) : (student.updatedAt ?? null) }
}

// Load request data in batches so directory and dashboard queries stay bounded.
export async function loadWorkflowActivity(
  students,
  schedules,
  now = Date.now(),
  includeCourseCodes = false,
) {
  const normalIds = []
  const advisingIds = []
  const advisingSchedules = []
  const currentTerm = students.some(
    (student) => student.role === ROLES.ADVISING_STUDENT && !schedules.get(idOf(student)),
  )
    ? await Term.findCurrent(new Date(now))
    : null
  const workflowTerms = new Map()
  const terms = new Set()
  for (const student of students) {
    const schedule = schedules.get(idOf(student))
    const term = schedule ? schedule.term : currentTerm?._id
    if (!term) continue
    workflowTerms.set(idOf(student), idOf(term))
    terms.add(idOf(term))
    if (student.role === ROLES.NORMAL_STUDENT) normalIds.push(student._id)
    else {
      advisingIds.push(student._id)
      if (schedule?._id) advisingSchedules.push(schedule._id)
    }
  }

  const termIds = [...terms]
  const advisingScope = { student: { $in: advisingIds }, term: { $in: termIds } }
  function readCourseRequests(query) {
    return (includeCourseCodes ? query.populate('course', 'code') : query).lean()
  }
  const [swaps, slotChanges, removals, extraHours, termDocs] = await Promise.all([
    normalIds.length
      ? SwapRequest.find({
          term: { $in: termIds },
          $or: [
            { student: { $in: normalIds } },
            { decidedBy: { $in: normalIds }, status: SWAP_REQUEST_STATUS.COMPLETED },
          ],
        })
          .sort({ updatedAt: -1, _id: -1 })
          .lean()
      : [],
    advisingSchedules.length
      ? readCourseRequests(SlotChangeRequest.find({ schedule: { $in: advisingSchedules } }))
      : [],
    advisingIds.length ? readCourseRequests(MandatoryRemovalRequest.find(advisingScope)) : [],
    advisingIds.length ? ExtraHoursRequest.find(advisingScope).lean() : [],
    termIds.length
      ? Term.find({ _id: { $in: termIds } })
          .select('swapDeadline advisingDeadline')
          .lean()
      : [],
  ])

  const termById = new Map(termDocs.map((term) => [idOf(term), term]))
  const activity = new Map(
    students.map((student) => {
      const key = idOf(student)
      return [
        key,
        {
          swaps: [],
          slotChanges: [],
          removals: [],
          extraHours: [],
          term: termById.get(workflowTerms.get(key)),
        },
      ]
    }),
  )

  function add(student, request, type) {
    const key = idOf(student)
    const data = activity.get(key)
    if (data && workflowTerms.get(key) === idOf(request.term)) data[type].push(request)
  }

  for (const request of swaps) {
    const deadline = termById.get(idOf(request.term))?.swapDeadline
    const expired =
      request.status === SWAP_REQUEST_STATUS.OPEN && deadline && now > timestamp(deadline)
    const swap = expired
      ? { ...request, status: SWAP_REQUEST_STATUS.EXPIRED, updatedAt: deadline }
      : request
    add(request.student, swap, 'swaps')
    if (
      swap.status === SWAP_REQUEST_STATUS.COMPLETED &&
      idOf(request.decidedBy) !== idOf(request.student)
    ) {
      add(request.decidedBy, swap, 'swaps')
    }
  }
  for (const data of activity.values()) {
    data.swaps.sort((a, b) => timestamp(b.updatedAt) - timestamp(a.updatedAt))
  }
  for (const request of slotChanges) add(request.student, request, 'slotChanges')
  for (const request of removals) add(request.student, request, 'removals')
  for (const request of extraHours) add(request.student, request, 'extraHours')
  return activity
}

export async function getWorkflowStatus(student, schedule) {
  const resolvedSchedule =
    schedule === undefined
      ? await StudentSchedule.findOne({ student: student._id }).sort({ updatedAt: -1 }).lean()
      : schedule
  const now = Date.now()
  const activity = await loadWorkflowActivity(
    [student],
    new Map([[idOf(student), resolvedSchedule]]),
    now,
  )
  return deriveWorkflowStatus(student, resolvedSchedule, activity.get(idOf(student)), now)
}
