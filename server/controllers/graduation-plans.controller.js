import { GraduationPlan, ExitExamRequest, User } from '../models/index.js'
import {
  GRADUATION_PLAN_STATUS as STATUS,
  REQUEST_DECISION as EXIT_EXAM_STATUS,
  ROLES,
} from '../constants/index.js'
import { saveWithGraduationEvent } from '../services/graduation-events.service.js'
import respond from '../utils/respond.js'
import AppError from '../utils/app-error.js'
import {
  getStudent,
  idOf,
  parseAssignments,
  planningContext,
  text,
  validId,
  validateFinalPlan,
  planAssignments,
  toPlacements,
} from '../services/graduation-plans.service.js'

const populated = (query) =>
  query
    .populate('student', 'fullName studentId major currentSemester')
    .populate('createdBy', 'fullName email')
    .populate('terms')
    .populate('placements.course', 'code name creditHours')
    .populate({ path: 'exitExamRequest', populate: { path: 'course', select: 'code name' } })
    .populate('history.by', 'fullName')

function planView(doc) {
  const p = doc.toObject()
  return {
    ...p,
    advisor: p.createdBy,
    assignments: (p.placements ?? []).map((a) => ({
      course: a.course,
      term: p.terms.find((t) => t.academicYear === a.academicYear && t.season === a.season),
    })),
    decisions: (p.history ?? [])
      .filter((h) => [STATUS.ACCEPTED, STATUS.DRAFT].includes(h.status) && h.by)
      .map((h) => ({
        decision: h.status === STATUS.DRAFT ? EXIT_EXAM_STATUS.REJECTED : STATUS.ACCEPTED,
        note: h.note,
        decidedAt: h.at,
        coordinator: h.by,
      })),
  }
}
export function planScope(user) {
  if (user.role === ROLES.ADVISOR) return { createdBy: user._id }
  if (user.role === ROLES.COORDINATOR) return { status: { $ne: STATUS.DRAFT } }
  return { student: user._id, status: STATUS.ACCEPTED }
}
export async function findPlan(req) {
  validId(req.params.id)
  const plan = await GraduationPlan.findOne({ _id: req.params.id, ...planScope(req.user) })
  if (!plan) throw new AppError(404, 'Graduation plan not found')
  return plan
}
function assertEditable(plan, user) {
  if (user.role !== ROLES.ADVISOR || idOf(plan.createdBy) !== idOf(user))
    throw new AppError(403, 'Only the creating Advisor can edit this plan')
  if (plan.status !== STATUS.DRAFT)
    throw new AppError(409, 'Submitted and accepted plans cannot be changed or deleted')
}

export async function options(req, res) {
  const students = await User.find({
    role: ROLES.ADVISING_STUDENT,
    ...(req.user.role === ROLES.ADVISOR ? { assignedAdvisor: req.user._id } : {}),
  })
    .select('fullName studentId major currentSemester')
    .sort({ fullName: 1 })
  const advisors =
    req.user.role === ROLES.COORDINATOR
      ? await User.find({ role: ROLES.ADVISOR }).select('fullName email')
      : []
  respond.success(res, { data: { students, advisors } })
}
export async function context(req, res) {
  const student = await getStudent(req.params.studentId, req.user, req.user.role === ROLES.ADVISOR)
  const result = await planningContext(student)
  respond.success(res, {
    data: {
      ...result,
      student: { _id: student._id, fullName: student.fullName, studentId: student.studentId },
    },
  })
}
export async function list(req, res) {
  const filter = planScope(req.user)
  const { status, advisor, from, to, q } = req.query
  if (status) {
    if (!Object.values(STATUS).includes(status)) throw new AppError(400, 'Unknown plan status')
    // Never let a requested status replace the access-control restriction.
    filter.$and = [{ status }]
  }
  if (advisor) {
    validId(advisor, 'advisor')
    filter.$and = [...(filter.$and ?? []), { createdBy: advisor }]
  }
  if (from || to) {
    filter.submittedAt = {}
    for (const [name, value] of [
      ['from', from],
      ['to', to],
    ]) {
      if (!value) continue
      if (
        typeof value !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
        Number.isNaN(Date.parse(value)) ||
        new Date(value).toISOString().slice(0, 10) !== value
      )
        throw new AppError(400, 'Use YYYY-MM-DD for submission dates')
      filter.submittedAt[name === 'from' ? '$gte' : '$lte'] = new Date(
        `${value}T${name === 'from' ? '00:00:00.000' : '23:59:59.999'}Z`,
      )
    }
    if (from && to && from > to) throw new AppError(400, 'The end date must follow the start date')
  }
  let plans = await populated(GraduationPlan.find(filter).sort({ submittedAt: -1, createdAt: -1 }))
  if (q) {
    const search = text(q, 'Search', 200).toLowerCase()
    plans = plans.filter((p) =>
      [p.student?.studentId, p.createdBy?.fullName, p.createdBy?.email].some((s) =>
        s?.toLowerCase().includes(search),
      ),
    )
  }
  respond.success(res, { data: plans.map(planView) })
}
export async function get(req, res) {
  const plan = await findPlan(req)
  respond.success(res, { data: planView(await populated(GraduationPlan.findById(plan._id))) })
}
export async function create(req, res) {
  const student = await getStudent(req.body.student, req.user, true)
  const ctx = await planningContext(student)
  const assignments = parseAssignments(req.body.assignments ?? [])
  checkDraftReferences(ctx, assignments)
  const plan = new GraduationPlan({
    student: student._id,
    createdBy: req.user._id,
    title: text(req.body.title, 'Title', 160),
    notes: text(req.body.notes ?? '', 'Notes', 4000, false),
    terms: ctx.terms.map((t) => t._id),
    placements: toPlacements(assignments, ctx.terms),
    exitExamRequest: req.body.exitExamRequest
      ? validId(req.body.exitExamRequest, 'exit exam')
      : null,
  })
  await checkExamReference(plan)
  await plan.save()
  respond.success(res, {
    status: 201,
    data: planView(await populated(GraduationPlan.findById(plan._id))),
    message: 'Private draft saved',
  })
}
async function checkExamReference(plan) {
  if (
    plan.exitExamRequest &&
    !(await ExitExamRequest.exists({
      _id: plan.exitExamRequest,
      student: plan.student,
      requestedBy: plan.createdBy,
      status: EXIT_EXAM_STATUS.APPROVED,
    }))
  ) {
    throw new AppError(400, 'Choose an approved exit exam belonging to this student and Advisor')
  }
}
function checkDraftReferences(ctx, assignments) {
  if (
    new Set(assignments.map((a) => a.course)).size !== assignments.length ||
    assignments.some(
      (a) =>
        !ctx.remaining.some((c) => idOf(c) === a.course) ||
        !ctx.terms.some((t) => idOf(t) === a.term),
    )
  ) {
    throw new AppError(
      400,
      'Draft assignments must use distinct remaining courses and planning terms',
    )
  }
}
export async function update(req, res) {
  const plan = await findPlan(req)
  assertEditable(plan, req.user)
  const student = await getStudent(idOf(plan.student), req.user, true)
  const ctx = await planningContext(student)
  if (req.body.title !== undefined) plan.title = text(req.body.title, 'Title', 160)
  if (req.body.notes !== undefined) plan.notes = text(req.body.notes, 'Notes', 4000, false)
  const assignments =
    req.body.assignments === undefined
      ? planAssignments(plan, ctx.terms)
      : parseAssignments(req.body.assignments)
  checkDraftReferences(ctx, assignments)
  plan.terms = ctx.terms.map((t) => t._id)
  plan.placements = toPlacements(assignments, ctx.terms)
  if (req.body.exitExamRequest !== undefined)
    plan.exitExamRequest = req.body.exitExamRequest
      ? validId(req.body.exitExamRequest, 'exit exam')
      : null
  await checkExamReference(plan)
  await plan.save()
  respond.success(res, {
    data: planView(await populated(GraduationPlan.findById(plan._id))),
    message: 'Private draft saved',
  })
}
export async function remove(req, res) {
  const plan = await findPlan(req)
  assertEditable(plan, req.user)
  // Include version and status to prevent deleting a concurrently submitted draft.
  const result = await GraduationPlan.deleteOne({
    _id: plan._id,
    __v: plan.__v,
    status: STATUS.DRAFT,
  })
  if (!result.deletedCount) throw new AppError(409, 'The plan changed. Refresh and try again')
  respond.success(res, { message: 'Draft deleted' })
}
export async function submit(req, res) {
  const plan = await findPlan(req)
  assertEditable(plan, req.user)
  await getStudent(idOf(plan.student), req.user, true)
  await validateFinalPlan(plan)
  plan.changeStatus(STATUS.SUBMITTED, req.user, 'Submitted for Coordinator review')
  plan.submittedAt = new Date()
  await saveWithGraduationEvent(plan, {
    submitted: true,
    message: 'A graduation plan is ready for review',
  })
  respond.success(res, { data: plan, message: 'Graduation plan submitted' })
}
export async function decide(req, res) {
  const plan = await findPlan(req)
  if (plan.status !== STATUS.SUBMITTED)
    throw new AppError(409, 'Only a submitted plan can receive a decision')
  const decision = req.body.decision
  if (![STATUS.ACCEPTED, EXIT_EXAM_STATUS.REJECTED].includes(decision))
    throw new AppError(400, 'Choose accepted or rejected')
  const note = text(req.body.note, 'Response note', 1000)
  if (decision === STATUS.ACCEPTED) {
    await validateFinalPlan(plan)
    plan.acceptedAt = new Date()
    plan.changeStatus(STATUS.ACCEPTED, req.user, note)
  } else {
    plan.changeStatus(STATUS.DRAFT, req.user, note)
    plan.acceptedAt = undefined
  }
  plan.decidedBy = req.user._id
  plan.decidedAt = new Date()
  plan.responseNote = note
  await saveWithGraduationEvent(plan, { message: `Graduation plan ${decision}: ${note}` })
  respond.success(res, {
    data: plan,
    message:
      decision === STATUS.ACCEPTED
        ? 'Graduation plan accepted'
        : 'Plan returned as a private draft',
  })
}
