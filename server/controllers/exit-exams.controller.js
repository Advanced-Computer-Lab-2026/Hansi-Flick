import { ExitExamRequest, GraduationPlan } from '../models/index.js'
import { REQUEST_DECISION as STATUS, GRADUATION_PLAN_STATUS, ROLES } from '../constants/index.js'
import AppError from '../utils/app-error.js'
import { saveWithGraduationEvent } from '../services/graduation-events.service.js'
import respond from '../utils/respond.js'
import {
  canPlaceCourse,
  getStudent,
  idOf,
  planningContext,
  planAssignments,
  text,
  validId,
  validateAssignments,
} from '../services/graduation-plans.service.js'

const populated = (q) =>
  q
    .populate('student', 'fullName studentId')
    .populate('requestedBy', 'fullName email')
    .populate('course', 'code name')
    .populate('terms')
    .populate('decidedBy', 'fullName')
const examView = (doc) => {
  const r = doc.toObject()
  return { ...r, advisor: r.requestedBy, coordinator: r.decidedBy }
}
const scope = (user) =>
  user.role === ROLES.COORDINATOR
    ? {}
    : user.role === ROLES.ADVISOR
      ? { requestedBy: user._id }
      : { student: user._id }
export async function list(req, res) {
  respond.success(res, {
    data: (await populated(ExitExamRequest.find(scope(req.user)).sort({ createdAt: -1 }))).map(
      examView,
    ),
  })
}
export async function get(req, res) {
  validId(req.params.id)
  const request = await populated(
    ExitExamRequest.findOne({ _id: req.params.id, ...scope(req.user) }),
  )
  if (!request) throw new AppError(404, 'Exit-exam request not found')
  respond.success(res, { data: examView(request) })
}
async function checkEligibility(student, course, terms, draft) {
  const ctx = await planningContext(student, terms)
  if (ctx.failedIds.length !== 1 || ctx.failedIds[0] !== course)
    throw new AppError(400, 'An exit exam requires exactly one remaining failed course')
  // If a placement is blocked by other planned courses, use the creator's draft
  // as evidence. No draft means the test uses only the failed course itself.
  const assignments = draft?.placements
    ? planAssignments(draft, ctx.terms)
    : (draft?.assignments ?? [])
  const otherAssignments = assignments.filter((a) => idOf(a.course) !== course)
  const failedCourse = ctx.remaining.find((c) => idOf(c) === course)
  const hasOffering = ctx.offerings.some(
    (o) =>
      idOf(o.course) === course &&
      failedCourse.offeringSeasons.includes(
        ctx.terms.find((t) => idOf(t) === idOf(o.term))?.season,
      ),
  )
  if (
    hasOffering &&
    (!draft ||
      ctx.remaining
        .filter((c) => ctx.fixedRemaining.includes(idOf(c)))
        .some(
          (c) => idOf(c) !== course && !otherAssignments.some((a) => idOf(a.course) === idOf(c)),
        ))
  ) {
    throw new AppError(
      400,
      'A repeat offering exists. Save a valid draft assigning every other remaining course before demonstrating that no placement remains',
    )
  }
  if (validateAssignments(ctx, otherAssignments).errors.length)
    throw new AppError(
      400,
      'Correct invalid draft assignments before using them as placement evidence',
    )
  if (canPlaceCourse(ctx, course, assignments))
    throw new AppError(400, 'This failed course can be repeated in a valid planning term')
  return ctx
}
export async function create(req, res) {
  const student = await getStudent(req.body.student, req.user, true)
  const course = validId(req.body.course, 'course')
  const reason = text(req.body.reason, 'Reason', 1000)
  let draft
  if (req.body.plan) {
    validId(req.body.plan, 'plan')
    draft = await GraduationPlan.findOne({
      _id: req.body.plan,
      student: student._id,
      createdBy: req.user._id,
      status: GRADUATION_PLAN_STATUS.DRAFT,
    })
    if (!draft) throw new AppError(404, 'Private draft not found')
  }
  const ctx = await checkEligibility(student, course, undefined, draft)
  // One pending or approved request per course; say so plainly instead of a raw
  // duplicate-key error.
  const existing = await ExitExamRequest.findOne({
    student: student._id,
    course,
    status: { $in: [STATUS.PENDING, STATUS.APPROVED] },
  })
    .select('status')
    .lean()
  if (existing)
    throw new AppError(
      409,
      existing.status === STATUS.PENDING
        ? 'An exit-exam request for this course is already waiting for the Coordinator'
        : 'An exit exam for this course is already approved',
    )
  const request = new ExitExamRequest({
    student: student._id,
    requestedBy: req.user._id,
    course,
    terms: ctx.terms.map((t) => t._id),
    reason,
    placementEvidence: (draft ? planAssignments(draft, ctx.terms) : []).map((a) => ({
      course: a.course,
      term: a.term,
    })),
  })
  await saveWithGraduationEvent(request, {
    submitted: true,
    exitExam: true,
    message: 'An exit-exam request requires review',
  })
  respond.success(res, {
    status: 201,
    data: examView(await populated(ExitExamRequest.findById(request._id))),
    message: 'Exit-exam request submitted',
  })
}
export async function decide(req, res) {
  validId(req.params.id)
  const request = await ExitExamRequest.findById(req.params.id).select('+placementEvidence')
  if (!request) throw new AppError(404, 'Exit-exam request not found')
  if (request.status !== STATUS.PENDING)
    throw new AppError(409, 'This request already has a decision')
  if (![STATUS.APPROVED, STATUS.REJECTED].includes(req.body.decision))
    throw new AppError(400, 'Choose approved or rejected')
  const note = text(req.body.note, 'Response note', 1000)
  if (req.body.decision === STATUS.APPROVED) {
    const student = await getStudent(idOf(request.student))
    const ctx = await planningContext(student, request.terms)
    if (
      ctx.failedIds.length !== 1 ||
      ctx.failedIds[0] !== idOf(request.course) ||
      ctx.terms.some((t, i) => idOf(t) !== idOf(ctx.currentTerms[i]))
    )
      throw new AppError(
        409,
        'Student eligibility or the planning horizon changed; reject this request and ask for a new one',
      )
    await checkEligibility(student, idOf(request.course), request.terms, {
      assignments: request.placementEvidence,
    })
    // The Coordinator reviews the recorded reason and validates that a repeat
    // cannot be placed; final plan validation also rechecks the placement.
  }
  request.changeStatus(req.body.decision, req.user, note)
  request.responseNote = note
  request.decidedBy = req.user._id
  request.decidedAt = new Date()
  await saveWithGraduationEvent(request, {
    exitExam: true,
    message: `Exit-exam request ${request.status}: ${note}`,
  })
  respond.success(res, {
    data: examView(await populated(ExitExamRequest.findById(request._id))),
    message: `Exit-exam request ${request.status}`,
  })
}
