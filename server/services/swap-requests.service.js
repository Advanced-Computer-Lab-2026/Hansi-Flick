import mongoose from 'mongoose'
import { NOTIFICATION_TYPES, SCHEDULE_STATUS, SWAP_REQUEST_STATUS } from '../constants/index.js'
import { StudentSchedule, SwapRequest, Term, User } from '../models/index.js'
import AppError from '../utils/app-error.js'
import { notify } from './notification.service.js'
import {
  formatSchedule,
  getSwapGroups,
  loadSchedule,
  resolveTerm,
  termSummary,
} from './schedules.service.js'

// Owner: Goda. Whole-schedule swap requests between normal students (reqs 35-39).
//
// A swap moves two students into each other's group: each takes the other's group
// number, template and every lecture, tutorial and lab slot. They must have exactly
// the same courses, including the same electives (TA rule), so nobody's subjects
// change and seat counts stay the same (one student leaves each slot, one joins).

const { OPEN, COMPLETED, WITHDRAWN, EXPIRED } = SWAP_REQUEST_STATUS

const isId = (value) => mongoose.isValidObjectId(value)

// All of a schedule's course codes, electives included (reqs 36, 37).
const courseCodeSet = (entries) =>
  entries
    .map((entry) => entry.course.code)
    .sort()
    .join('|')

const deadlinePassed = (term, now = new Date()) => now > new Date(term.swapDeadline)

async function inTransaction(work) {
  const session = await mongoose.startSession()
  try {
    let result
    await session.withTransaction(async () => {
      result = await work(session)
    })
    return result
  } finally {
    await session.endSession()
  }
}

// Moves a request out of Open only if it is still Open at that moment, so a
// withdrawal, an expiry and a completion can never overwrite each other.
async function closeIfOpen(requestId, status, by, note, session) {
  const result = await SwapRequest.updateOne(
    { _id: requestId, status: OPEN },
    {
      $set: { status },
      $push: { history: { status, by: by?._id ?? by ?? undefined, at: new Date(), note } },
    },
    { session },
  )
  return result.modifiedCount === 1
}

// Open requests become Expired once the term's swap deadline has passed (req 38).
// Run before every read or change, so a stale "Open" is never shown or acted on.
export async function expireOverdueRequests(now = new Date()) {
  const overdueTerms = await Term.find({ swapDeadline: { $lt: now } })
    .select('_id')
    .lean()
  if (!overdueTerms.length) return
  const overdue = await SwapRequest.find({
    status: OPEN,
    term: { $in: overdueTerms.map((term) => term._id) },
  })
    .select('_id')
    .lean()
  for (const request of overdue) {
    await closeIfOpen(request._id, EXPIRED, null, 'The swap deadline passed')
  }
}

// The student's processed schedule for the term, or a clear refusal.
async function processedScheduleOf(user, term) {
  const schedule = await loadSchedule(user._id, term._id)
  if (!schedule || schedule.status !== SCHEDULE_STATUS.PROCESSED) {
    throw new AppError(409, 'Your schedule for this term is not processed yet')
  }
  if (schedule.template?.studyGroup == null) {
    throw new AppError(409, 'Your schedule is not linked to a study group')
  }
  return schedule
}

function assertBeforeDeadline(term) {
  if (deadlinePassed(term)) throw new AppError(409, 'The swap deadline has passed')
}

// What a student may see of a request. Other students never see who asked (req 36).
function requestView(request, extra = {}) {
  return {
    _id: request._id,
    status: request.status,
    currentGroup: request.currentGroup,
    desiredGroups: request.desiredGroups,
    createdAt: request.createdAt,
    decidedAt: request.decidedAt ?? null,
    swappedGroup: request.swappedGroup ?? null,
    ...extra,
  }
}

// ---------------------------------------------------------------------------
// Req 35: submit a request
// ---------------------------------------------------------------------------

function parseDesiredGroups(value) {
  if (!Array.isArray(value) || value.length === 0) {
    throw new AppError(400, 'Choose at least one desired group', [
      { field: 'desiredGroups', message: 'Choose at least one desired group' },
    ])
  }
  const groups = value.map(Number)
  if (groups.some((group) => !Number.isInteger(group) || group < 1)) {
    throw new AppError(400, 'Desired groups must be group numbers', [
      { field: 'desiredGroups', message: 'Desired groups must be group numbers' },
    ])
  }
  return [...new Set(groups)].sort((a, b) => a - b)
}

// Students who could complete a request: in one of the desired groups, processed
// schedule, exactly the same courses (req 36). Used to tell them it is open.
async function studentsWhoCanComplete(request, requesterSchedule) {
  const codes = courseCodeSet(requesterSchedule.entries)
  const candidates = await StudentSchedule.find({
    term: request.term,
    status: SCHEDULE_STATUS.PROCESSED,
    student: { $ne: request.student },
  })
    .populate('entries.course', 'code')
    .populate('template', 'studyGroup')
    .lean()
  return candidates
    .filter(
      (schedule) =>
        request.desiredGroups.includes(schedule.template?.studyGroup) &&
        courseCodeSet(schedule.entries) === codes,
    )
    .map((schedule) => schedule.student)
}

export async function submitRequest(user, body = {}) {
  await expireOverdueRequests()
  const term = await resolveTerm(body.term)
  assertBeforeDeadline(term)
  const schedule = await processedScheduleOf(user, term)
  const desiredGroups = parseDesiredGroups(body.desiredGroups)

  // Only groups the student could actually move into (req 34's list).
  const { groups } = await getSwapGroups(user, { term: String(term._id) })
  const eligible = new Set(groups.map((group) => group.studyGroup))
  const notEligible = desiredGroups.filter((group) => !eligible.has(group))
  if (notEligible.length) {
    throw new AppError(
      400,
      `Group ${notEligible.join(', ')} ${notEligible.length === 1 ? "doesn't" : "don't"} have exactly your courses`,
      [{ field: 'desiredGroups', message: 'Choose only groups with exactly your courses' }],
    )
  }

  if (await SwapRequest.exists({ student: user._id, term: term._id, status: OPEN })) {
    throw new AppError(409, 'You already have an open swap request. Withdraw it first')
  }

  const request = new SwapRequest({
    student: user._id,
    term: term._id,
    schedule: schedule._id,
    // Taken from the processed record; the student cannot choose it (req 35).
    currentGroup: schedule.template.studyGroup,
    desiredGroups,
  })
  request.changeStatus(OPEN, user)
  try {
    await request.save()
  } catch (error) {
    // Two submissions at once: the unique index lets only one stay open.
    if (error?.code === 11000) {
      throw new AppError(409, 'You already have an open swap request. Withdraw it first')
    }
    throw error
  }

  const recipients = await studentsWhoCanComplete(request, schedule)
  for (const recipient of recipients) {
    await notify(
      recipient,
      NOTIFICATION_TYPES.SWAP_OPENED,
      `A student in group ${request.currentGroup} wants to swap into your group. You can review it on the schedule swap page.`,
      { link: '/schedule-swap' },
    )
  }

  return requestView(request.toObject())
}

// ---------------------------------------------------------------------------
// Req 36: open requests the student could complete
// ---------------------------------------------------------------------------

export async function listOpenForMe(user, { term: termId } = {}) {
  await expireOverdueRequests()
  const term = await resolveTerm(termId)
  const mine = await loadSchedule(user._id, term._id)
  const myGroup = mine?.template?.studyGroup
  if (!mine || mine.status !== SCHEDULE_STATUS.PROCESSED || myGroup == null) {
    return { term: termSummary(term), eligible: false, myGroup: null, requests: [] }
  }

  const open = await SwapRequest.find({
    term: term._id,
    status: OPEN,
    desiredGroups: myGroup,
    student: { $ne: user._id },
  })
    .sort({ createdAt: 1 })
    .lean()

  const myCodes = courseCodeSet(mine.entries)
  const requests = []
  for (const request of open) {
    const theirs = await loadSchedule(request.student, term._id)
    if (!theirs || theirs.status !== SCHEDULE_STATUS.PROCESSED) continue
    if (courseCodeSet(theirs.entries) !== myCodes) continue
    const schedule = formatSchedule(theirs)
    delete schedule._id
    requests.push(requestView(request, { schedule }))
  }
  return {
    term: termSummary(term),
    eligible: true,
    deadlinePassed: deadlinePassed(term),
    myGroup,
    requests,
  }
}

// ---------------------------------------------------------------------------
// Req 37: complete a request
// ---------------------------------------------------------------------------

export async function completeRequest(user, requestId) {
  if (!isId(requestId)) throw new AppError(404, 'Swap request not found')
  await expireOverdueRequests()

  const result = await inTransaction(async (session) => {
    // Everything is checked again inside the transaction, right before the change.
    const request = await SwapRequest.findById(requestId).session(session)
    if (!request) throw new AppError(404, 'Swap request not found')
    if (String(request.student) === String(user._id)) {
      throw new AppError(409, "You can't complete your own swap request")
    }
    if (request.status !== OPEN) {
      throw new AppError(409, 'This swap request is no longer open')
    }
    const term = await Term.findById(request.term).session(session)
    if (!term) throw new AppError(404, 'Term not found')
    assertBeforeDeadline(term)

    const loadFull = (studentId) =>
      StudentSchedule.findOne({ student: studentId, term: term._id })
        .session(session)
        .populate('entries.course', 'code')
        .populate('template', 'studyGroup')
    const [theirs, mine] = await Promise.all([loadFull(request.student), loadFull(user._id)])

    if (!theirs || theirs.status !== SCHEDULE_STATUS.PROCESSED) {
      throw new AppError(409, "The requester's schedule is no longer processed")
    }
    if (!mine || mine.status !== SCHEDULE_STATUS.PROCESSED) {
      throw new AppError(409, 'Your schedule for this term is not processed')
    }
    const theirGroup = theirs.template?.studyGroup
    const myGroup = mine.template?.studyGroup
    if (theirGroup == null || myGroup == null) {
      throw new AppError(409, 'Both schedules must belong to a study group')
    }
    if (theirGroup !== request.currentGroup) {
      throw new AppError(409, "The requester's group changed since they asked")
    }
    if (!request.desiredGroups.includes(myGroup)) {
      throw new AppError(409, `The requester doesn't want group ${myGroup}`)
    }
    if (courseCodeSet(theirs.entries) !== courseCodeSet(mine.entries)) {
      throw new AppError(409, "Your courses don't exactly match the requester's")
    }

    const [requester, completer] = await Promise.all([
      User.findById(request.student).session(session),
      User.findById(user._id).session(session),
    ])

    // Exchange the whole schedules: group template and every slot (req 37).
    const theirEntries = theirs.entries.map((entry) => entry.toObject())
    const myEntries = mine.entries.map((entry) => entry.toObject())
    const theirTemplate = theirs.template._id
    const myTemplate = mine.template._id
    theirs.set({ entries: myEntries, template: myTemplate })
    mine.set({ entries: theirEntries, template: theirTemplate })
    requester.studyGroup = myGroup
    completer.studyGroup = theirGroup
    await theirs.save({ session })
    await mine.save({ session })
    await requester.save({ session })
    await completer.save({ session })

    const now = new Date()
    request.decidedBy = user._id
    request.decidedAt = now
    request.swappedGroup = myGroup
    request.changeStatus(COMPLETED, user, `Swapped with a student in group ${myGroup}`)
    await request.save({ session })

    // The completer's own open request asked to leave a group they're no longer in.
    const ownOpen = await SwapRequest.findOne({
      student: user._id,
      term: term._id,
      status: OPEN,
    }).session(session)
    if (ownOpen) {
      await closeIfOpen(
        ownOpen._id,
        WITHDRAWN,
        user,
        `Withdrawn automatically: you moved to group ${theirGroup} by completing another request`,
        session,
      )
    }

    return {
      request,
      newGroup: theirGroup,
      requesterNewGroup: myGroup,
      withdrewOwn: Boolean(ownOpen),
    }
  })

  // Notifications never undo a completed swap.
  try {
    await notify(
      result.request.student,
      NOTIFICATION_TYPES.SWAP_COMPLETED,
      `Your swap request was completed. You are now in group ${result.requesterNewGroup}.`,
      { link: '/my-schedule' },
    )
  } catch (error) {
    console.error('Could not send the swap notification:', error.message)
  }

  return {
    newGroup: result.newGroup,
    withdrewOwnRequest: result.withdrewOwn,
  }
}

// ---------------------------------------------------------------------------
// Req 38: my submitted and completed requests
// ---------------------------------------------------------------------------

export async function listMine(user) {
  await expireOverdueRequests()
  const [submitted, completed] = await Promise.all([
    SwapRequest.find({ student: user._id }).populate('term', 'academicYear season').lean(),
    SwapRequest.find({ decidedBy: user._id, status: COMPLETED, student: { $ne: user._id } })
      .populate('term', 'academicYear season')
      .lean(),
  ])
  const view = (request, role) =>
    requestView(request, {
      // submitted: my own request. completed: another student's request I completed,
      // which moved me from my group (swappedGroup) into theirs (currentGroup).
      role,
      term: request.term && termSummary(request.term),
      canWithdraw: role === 'submitted' && request.status === OPEN,
    })
  return [
    ...submitted.map((request) => view(request, 'submitted')),
    ...completed.map((request) => view(request, 'completed')),
  ].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
}

// ---------------------------------------------------------------------------
// Req 39: withdraw my open request
// ---------------------------------------------------------------------------

export async function withdrawRequest(user, requestId) {
  if (!isId(requestId)) throw new AppError(404, 'Swap request not found')
  await expireOverdueRequests()
  const request = await SwapRequest.findOne({ _id: requestId, student: user._id }).lean()
  if (!request) throw new AppError(404, 'Swap request not found')
  if (request.status !== OPEN || !(await closeIfOpen(request._id, WITHDRAWN, user))) {
    const { status } = await SwapRequest.findById(request._id).select('status').lean()
    throw new AppError(409, `This request is ${status}, so it can't be withdrawn`)
  }
  return requestView(await SwapRequest.findById(request._id).lean())
}
