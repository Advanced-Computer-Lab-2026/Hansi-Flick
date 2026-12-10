import mongoose from 'mongoose'
import { Preference, Slot } from '../models/index.js'
import AppError from '../utils/app-error.js'
import { courseBundles, findOptions, noBundleReason } from './auto-scheduler.js'
import { resolveTerm } from './schedules.service.js'
import {
  SLOT_FIELDS,
  assertCanAssign,
  assertNoClash,
  blockedReason,
  getOverview,
  inTransaction,
  loadDraft,
  loadSlotOfEntry,
  loadStudent,
  requiredTypes,
  slotView,
  takeSeat,
  weekMeetings,
} from './slot-assignment.service.js'
import { lectureGroupConflict } from './slot-lecture-group.js'

// Owner: Goda. Sprint 3 feature 4: "Auto-assign slots" on the slot assignment page.
// Builds a few clash-free weeks for the courses still missing slots, scored against
// the student's preferences (req 57, which until now were only displayed), and
// applies the one the Advisor picks with the same checks as manual assignment
// (reqs 75-78): seats, clashes and lecture groups, inside one transaction.

const same = (a, b) => String(a?._id ?? a) === String(b?._id ?? b)

async function loadEditableDraft(user, studentId, query, session = null) {
  const student = await loadStudent(studentId)
  assertCanAssign(user, student)
  const term = await resolveTerm(query?.term)
  const schedule = await loadDraft(student._id, term._id, session)
  const reason = blockedReason(schedule)
  if (reason) throw new AppError(409, reason)
  return { student, term, schedule }
}

const preferenceSummary = (preference) =>
  preference
    ? {
        submitted: true,
        priorities: preference.priorities ?? [],
        desiredDaysOff: preference.desiredDaysOff ?? [],
        avoidedDays: preference.avoidedDays ?? [],
        preferredDays: preference.preferredDays ?? [],
        avoidedTimeRanges: preference.avoidedTimeRanges ?? [],
        preferredTimeRanges: preference.preferredTimeRanges ?? [],
        preferredGroups: preference.preferredGroups ?? [],
        note: preference.note ?? '',
      }
    : { submitted: false }

// Up to three options for every course that still misses a lecture, tutorial or lab.
export async function getAutoOptions(user, studentId, query = {}) {
  const { student, term, schedule } = await loadEditableDraft(user, studentId, query)

  const assignedIds = schedule.entries.flatMap((entry) => entry.slots)
  const assigned = (
    await Slot.find({ _id: { $in: assignedIds } })
      .select(SLOT_FIELDS)
      .lean()
  ).map(slotView)

  const courses = []
  for (const entry of schedule.entries) {
    // A course or offering deleted since it was added can't be scheduled.
    if (!entry.course || !entry.offering) continue
    const own = assigned.filter((slot) => entry.slots.some((id) => same(id, slot)))
    const missingTypes = requiredTypes(entry.course).filter(
      (type) => !own.some((slot) => slot.slotType === type),
    )
    if (!missingTypes.length) continue
    const slots = (
      await Slot.find({ offering: entry.offering._id ?? entry.offering })
        .select(SLOT_FIELDS)
        .lean()
    ).map(slotView)
    courses.push({
      courseId: String(entry.course._id),
      code: entry.course.code,
      name: entry.course.name,
      missingTypes,
      bundles: courseBundles({ missingTypes, slots, assigned: own }),
      noBundleReason: noBundleReason({ missingTypes, slots }),
    })
  }
  if (!courses.length) {
    throw new AppError(409, 'Every course in the draft already has all its slots')
  }

  const preference = await Preference.findOne({ student: student._id, term: term._id }).lean()
  const options = findOptions({ courses, fixed: assigned, preference })

  return {
    preference: preferenceSummary(preference),
    courses: courses.map(({ courseId, code, name, missingTypes, bundles, noBundleReason }) => ({
      courseId,
      code,
      name,
      missingTypes,
      choices: bundles.length,
      // Why no option can include it (when it has no usable groups at all).
      blockedReason: bundles.length ? null : noBundleReason,
    })),
    options: options.map((option) => ({
      ...option,
      picks: option.picks.map((pick) => ({
        courseId: pick.courseId,
        code: pick.code,
        slots: pick.slots.map(
          ({ _id, slotType, groupNumber, lectureGroup, seatsLeft, meetings }) => ({
            _id,
            slotType,
            groupNumber,
            lectureGroup,
            seatsLeft,
            meetings,
          }),
        ),
      })),
    })),
  }
}

// Applies the chosen option. Every rule is checked again: the draft may have changed,
// or someone may have taken the last seat, since the options were shown.
export async function applyAutoOption(user, studentId, body = {}, query = {}) {
  const picks = Array.isArray(body.picks) ? body.picks : []

  const applied = await inTransaction(async (session) => {
    // Who may change this draft is checked before anything in the request.
    const { schedule } = await loadEditableDraft(user, studentId, query, session)
    if (!picks.length) throw new AppError(400, 'Choose an option to apply')
    const others = await weekMeetings(schedule, [], session)
    let count = 0

    for (const pick of picks) {
      const entry = mongoose.isValidObjectId(pick?.courseId)
        ? schedule.entries.find((item) => same(item.course, pick.courseId))
        : null
      if (!entry) throw new AppError(400, "A course in this option isn't in the draft anymore")
      const ids = Array.isArray(pick.slotIds) ? pick.slotIds : []
      if (!ids.length) {
        throw new AppError(400, `Choose the slots for ${entry.course.code}`, [
          { field: 'picks', message: 'Every course needs at least one slot' },
        ])
      }
      const slots = []
      for (const id of ids) slots.push(await loadSlotOfEntry(entry, id, session))

      const existing = await Slot.find({ _id: { $in: entry.slots } })
        .session(session)
        .select('slotType groupNumber lectureGroup')
        .lean()
      for (const slot of slots) {
        if (slots.filter((other) => other.slotType === slot.slotType).length > 1) {
          throw new AppError(400, `Choose only one ${slot.slotType} for ${entry.course.code}`, [
            { field: 'picks', message: 'One slot of each type' },
          ])
        }
        if (existing.some((other) => other.slotType === slot.slotType)) {
          throw new AppError(409, 'The draft changed since these options were made. Refresh them')
        }
        const conflict = lectureGroupConflict(slot, [
          ...existing,
          ...slots.filter((other) => other !== slot),
        ])
        if (conflict) throw new AppError(409, `${entry.course.code}: ${conflict}`)
      }
      for (const slot of slots) {
        assertNoClash(slot, others)
        others.push(
          ...slot.meetings.map((meeting) => ({
            courseCode: entry.course.code,
            slotType: slot.slotType,
            groupNumber: slot.groupNumber,
            meeting,
          })),
        )
      }
      for (const slot of slots) await takeSeat(slot, entry, session)
      entry.slots.push(...slots.map((slot) => slot._id))
      count += slots.length
    }

    await schedule.save({ session })
    return count
  })

  return {
    message: `${applied} ${applied === 1 ? 'slot' : 'slots'} assigned`,
    data: await getOverview(user, studentId, query),
  }
}
