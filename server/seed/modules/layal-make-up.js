import {
  MAKE_UP_SESSION_STATUS,
  NOTIFICATION_TYPES,
  REFERENCE_PREFIXES,
} from '../../constants/index.js'
import { MakeUpSession, Slot, StudentSchedule } from '../../models/index.js'
import {
  dayOfDate,
  findFreeRooms,
  findGroupFreeTimes,
  isTeachingDay,
  isoDate,
  toDay,
} from '../../services/free-time.service.js'
import { cairoNow } from '../../services/appointments.service.js'
import { describeSession, groupName } from '../../services/make-up-sessions.service.js'
import { notify } from '../../services/notification.service.js'
import { nextReference } from '../../utils/next-reference.js'

// Owner: Layal. Sprint 3 feature 2 (make-up session planner), in both seed modes.
//
// In the current term, for the groups with the most students:
// - an upcoming make-up session at the group's best time (every student free when
//   possible), with the students notified
// - one that already took place last week
// - an upcoming one the Coordinator cancelled, with a reason
// Dates are relative to the day the seed runs, so the demo always has a past and a
// future. Other groups are left alone so the demo can plan one live.

const DAY_MS = 24 * 60 * 60 * 1000

// The nearest teaching day before (step -1) or after (step 1) today, `skip` days in.
function teachingDayFrom(term, today, step, skip = 0) {
  let found = 0
  for (let offset = step; Math.abs(offset) <= 40; offset += step) {
    const day = new Date(toDay(today).getTime() + offset * DAY_MS)
    if (isTeachingDay(day, term) && found++ === skip) return isoDate(day)
  }
  return null
}

// The term's groups with the most students, largest first.
async function busiestGroups(term, limit) {
  const counts = await StudentSchedule.aggregate([
    { $match: { term: term._id } },
    { $unwind: '$entries' },
    { $unwind: '$entries.slots' },
    { $group: { _id: '$entries.slots', count: { $sum: 1 } } },
    { $sort: { count: -1, _id: 1 } },
    { $limit: limit },
  ])
  const slots = await Slot.find({ _id: { $in: counts.map((c) => c._id) } })
    .populate({ path: 'offering', select: 'course', populate: { path: 'course', select: 'code' } })
    .lean()
  const byId = new Map(slots.map((slot) => [String(slot._id), slot]))
  return counts.map((c) => byId.get(String(c._id))).filter(Boolean)
}

// The first daily slot on `date` that has a free room, fewest clashes first.
async function bestTimeOn(slot, term, from, to) {
  const { options, studentIds } = await findGroupFreeTimes({ slotId: slot._id, from, to })
  for (const option of options) {
    const rooms = await findFreeRooms({ term, ...option })
    if (rooms.length) return { option, room: rooms[0], studentIds }
  }
  return null
}

async function createSession({ slot, term, option, room, reason, coordinator, at }) {
  const session = new MakeUpSession({
    reference: await nextReference(REFERENCE_PREFIXES.MAKE_UP_SESSION),
    term: term._id,
    offering: slot.offering._id,
    slot: slot._id,
    date: toDay(option.date),
    day: dayOfDate(option.date),
    startTime: option.startTime,
    endTime: option.endTime,
    room,
    reason,
    createdBy: coordinator._id,
  })
  session.changeStatus(MAKE_UP_SESSION_STATUS.SCHEDULED, coordinator)
  session.history.at(-1).at = at
  await session.save()
  return session
}

export default async function seedMakeUps(base) {
  const term = base.terms.current
  const coordinator = base.users.coordinator
  if (!term || !coordinator) return

  const today = cairoNow().date
  const tomorrow = teachingDayFrom(term, today, 1)
  const lastWeek = teachingDayFrom(term, today, -1, 4)
  if (!tomorrow) return // teaching has ended: nothing upcoming to show

  const [upcomingGroup, cancelledGroup, pastGroup] = await busiestGroups(term, 3)
  if (!upcomingGroup) return
  const tenDaysOn = isoDate(new Date(toDay(tomorrow).getTime() + 9 * DAY_MS))
  const bookedAt = new Date(Date.now() - 2 * DAY_MS)

  // 1. Upcoming, everyone notified.
  const upcoming = await bestTimeOn(upcomingGroup, term, tomorrow, tenDaysOn)
  if (upcoming) {
    const session = await createSession({
      slot: upcomingGroup,
      term,
      ...upcoming,
      reason: 'Lecture cancelled on the university open day',
      coordinator,
      at: bookedAt,
    })
    const name = groupName(upcomingGroup.offering?.course?.code, upcomingGroup)
    for (const student of upcoming.studentIds) {
      await notify(
        student,
        NOTIFICATION_TYPES.MAKE_UP_SCHEDULED,
        `${name} has a make-up session on ${describeSession(session)}. Reason: ${session.reason}`,
        { link: '/make-up-sessions' },
      )
    }
  }

  // 2. Cancelled before it took place.
  if (cancelledGroup) {
    const found = await bestTimeOn(cancelledGroup, term, tomorrow, tenDaysOn)
    if (found) {
      const session = await createSession({
        slot: cancelledGroup,
        term,
        ...found,
        reason: 'Extra session to revise before the quiz',
        coordinator,
        at: bookedAt,
      })
      session.cancelReason = 'The quiz moved to the next week, so the revision moves too'
      session.changeStatus(MAKE_UP_SESSION_STATUS.CANCELLED, coordinator, session.cancelReason)
      await session.save()
    }
  }

  // 3. Took place last week. Booked directly: the planner only offers future times.
  if (pastGroup && lastWeek) {
    const rooms = await findFreeRooms({
      term,
      date: lastWeek,
      startTime: '15:45',
      endTime: '17:15',
    })
    if (rooms.length) {
      await createSession({
        slot: pastGroup,
        term,
        option: { date: lastWeek, startTime: '15:45', endTime: '17:15' },
        room: rooms[0],
        reason: 'Class missed for the national holiday',
        coordinator,
        at: new Date(toDay(lastWeek).getTime() - 3 * DAY_MS),
      })
    }
  }
}
