import {
  DAY_LABELS,
  DAY_ORDER,
  PREFERENCE_CATEGORIES,
  SLOT_TYPES,
  SLOT_TYPE_LABELS,
  formatTimeRange,
  meetingsClash,
} from '../constants/index.js'
import { lectureGroupConflict } from './slot-lecture-group.js'

// Owner: Goda. Sprint 3 feature 4, the preference-aware auto-scheduler. Pure functions
// (no database), unit-tested in auto-scheduler.test.js.
//
// Given the courses in a draft and the lecture, tutorial and lab groups each still
// needs, it builds full weeks that:
//   - use only groups with seats left,
//   - keep every course's tutorial, lab and lecture in the same lecture group
//     (the same rule as manual assignment),
//   - never clash with each other or with the slots already assigned,
// and scores each week against the student's ranked preferences (req 57). The best
// few, each laid out differently, are returned for the Advisor to choose from.

const {
  PREFERRED_DAYS,
  AVOIDED_DAYS,
  PREFERRED_TIME_RANGES,
  AVOIDED_TIME_RANGES,
  PREFERRED_GROUPS,
  DESIRED_DAYS_OFF,
} = PREFERENCE_CATEGORIES

export const BEAM_WIDTH = 300
export const MAX_OPTIONS = 3

const overlaps = (a, b) => a.startTime < b.endTime && b.startTime < a.endTime
const dayMatches = (range, meeting) => !range.day || range.day === meeting.day
const rangeLabel = (range) =>
  `${formatTimeRange(range.startTime, range.endTime)}${range.day ? ` on ${DAY_LABELS[range.day]}` : ''}`
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`

// ---------------------------------------------------------------------------
// Candidates per course
// ---------------------------------------------------------------------------

// Every way to fill one course's missing slot types: one group per type, seats left,
// the same lecture group as the slots it already has, and no clash inside the course.
// `slots` are the offering's groups (with seatsLeft); `assigned` its assigned slots.
export function courseBundles({ missingTypes, slots, assigned }) {
  let bundles = [[]]
  for (const type of missingTypes) {
    const candidates = slots.filter((slot) => slot.slotType === type && slot.seatsLeft > 0)
    const next = []
    for (const bundle of bundles) {
      for (const slot of candidates) {
        if (lectureGroupConflict(slot, [...assigned, ...bundle])) continue
        const clash = bundle.some((other) =>
          other.meetings.some((m) => slot.meetings.some((n) => meetingsClash(m, n))),
        )
        if (!clash) next.push([...bundle, slot])
      }
    }
    bundles = next
  }
  return missingTypes.length ? bundles : []
}

// Why courseBundles found nothing, in words the Advisor can act on.
export function noBundleReason({ missingTypes, slots }) {
  const full = missingTypes.find(
    (type) => !slots.some((slot) => slot.slotType === type && slot.seatsLeft > 0),
  )
  if (full) return `No ${SLOT_TYPE_LABELS[full].toLowerCase()} group has seats left`
  return "The groups with seats left don't match its lecture group or clash with each other"
}

// ---------------------------------------------------------------------------
// Scoring against the student's preferences (req 57)
// ---------------------------------------------------------------------------

// How much each ranked category counts: the first of n ranked counts n, the last 1.
// Categories the student filled in but didn't rank count 1.
function categoryWeights(preference) {
  const ranked = preference?.priorities ?? []
  return (category) => {
    const index = ranked.indexOf(category)
    return index === -1 ? 1 : ranked.length - index
  }
}

// One week scored against the preferences: 0-100 (null when there are none to
// check), plus one line per preference saying whether it is met.
export function scoreWeek(meetings, groups, preference) {
  const weightOf = categoryWeights(preference)
  const reasons = []
  let total = 0
  let weights = 0
  const add = (category, satisfied) => {
    total += weightOf(category) * satisfied
    weights += weightOf(category)
  }
  const count = meetings.length || 1

  const daysOff = preference?.desiredDaysOff ?? []
  if (daysOff.length) {
    const free = daysOff.filter((day) => !meetings.some((m) => m.day === day))
    add(DESIRED_DAYS_OFF, free.length / daysOff.length)
    for (const day of daysOff) {
      reasons.push({
        category: DESIRED_DAYS_OFF,
        met: free.includes(day),
        text: free.includes(day) ? `${DAY_LABELS[day]} off` : `Classes on ${DAY_LABELS[day]}`,
      })
    }
  }

  const avoidedDays = preference?.avoidedDays ?? []
  if (avoidedDays.length) {
    const onAvoided = meetings.filter((m) => avoidedDays.includes(m.day)).length
    add(AVOIDED_DAYS, 1 - onAvoided / count)
    reasons.push({
      category: AVOIDED_DAYS,
      met: onAvoided === 0,
      text:
        onAvoided === 0
          ? `Nothing on ${avoidedDays.map((d) => DAY_LABELS[d]).join(', ')}`
          : `${plural(onAvoided, 'class')} on days to avoid`,
    })
  }

  const preferredDays = preference?.preferredDays ?? []
  if (preferredDays.length) {
    const onPreferred = meetings.filter((m) => preferredDays.includes(m.day)).length
    add(PREFERRED_DAYS, onPreferred / count)
    reasons.push({
      category: PREFERRED_DAYS,
      met: onPreferred === meetings.length,
      text: `${onPreferred} of ${meetings.length} classes on preferred days`,
    })
  }

  // Several ranges still count as one category (averaged), so listing more of them
  // doesn't outweigh preferences the student ranked higher.
  const avoidedRanges = preference?.avoidedTimeRanges ?? []
  let avoidedSum = 0
  for (const range of avoidedRanges) {
    const inRange = meetings.filter((m) => dayMatches(range, m) && overlaps(range, m)).length
    avoidedSum += 1 - inRange / count
    reasons.push({
      category: AVOIDED_TIME_RANGES,
      met: inRange === 0,
      text:
        inRange === 0
          ? `Nothing at ${rangeLabel(range)}`
          : `${plural(inRange, 'class')} at ${rangeLabel(range)}`,
    })
  }
  if (avoidedRanges.length) add(AVOIDED_TIME_RANGES, avoidedSum / avoidedRanges.length)

  const preferredRanges = preference?.preferredTimeRanges ?? []
  if (preferredRanges.length) {
    const inside = meetings.filter((m) =>
      preferredRanges.some(
        (r) => dayMatches(r, m) && m.startTime >= r.startTime && m.endTime <= r.endTime,
      ),
    ).length
    add(PREFERRED_TIME_RANGES, inside / count)
    reasons.push({
      category: PREFERRED_TIME_RANGES,
      met: inside === meetings.length,
      text: `${inside} of ${meetings.length} classes in preferred times`,
    })
  }

  const preferredGroups = preference?.preferredGroups ?? []
  if (preferredGroups.length && groups.length) {
    const matching = groups.filter((g) => preferredGroups.includes(g)).length
    add(PREFERRED_GROUPS, matching / groups.length)
    reasons.push({
      category: PREFERRED_GROUPS,
      met: matching === groups.length,
      text: `${matching} of ${groups.length} tutorials and labs in group ${preferredGroups.join(' or ')}`,
    })
  }

  // Most important preference first, as the student ranked them.
  const order = (category) => -weightOf(category)
  reasons.sort((a, b) => order(a.category) - order(b.category))
  return { score: weights ? Math.round((total / weights) * 100) : null, reasons }
}

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

const daysUsed = (meetings) => new Set(meetings.map((m) => m.day)).size
// Tutorial and lab group numbers: the student's study group (domain decision).
const groupNumbers = (slots) =>
  slots.filter((s) => s.slotType !== SLOT_TYPES.LECTURE).map((s) => s.groupNumber)

// Sort key: preference score first, then fewer days on campus.
const rank = (state, preference) => {
  const { score } = scoreWeek(state.meetings, groupNumbers(state.slots), preference)
  return (score ?? 0) * 10 - daysUsed(state.meetings)
}

// What each course gets and when, so two options that differ only in groups meeting
// at exactly the same times (which look identical to the student) don't both appear.
const layout = (picks) =>
  picks
    .flatMap((pick) =>
      pick.slots.flatMap((slot) =>
        slot.meetings.map(
          (m) =>
            `${pick.code} ${slot.slotType} ${m.day} ${m.startTime}-${m.endTime} ${m.frequency ?? ''}${m.weeks ?? ''}`,
        ),
      ),
    )
    .sort()
    .join('|')

// `courses`: [{ courseId, code, bundles, noBundleReason }]; `fixed`: the already assigned slots
// (with meetings). Returns up to MAX_OPTIONS options, best first, each with its picks,
// score, reasons and the courses that couldn't be placed (and why).
export function findOptions({
  courses,
  fixed,
  preference,
  beamWidth = BEAM_WIDTH,
  maxOptions = MAX_OPTIONS,
}) {
  const fixedMeetings = fixed.flatMap((slot) => slot.meetings)
  // Fewest choices first: the hardest courses are placed while the week is emptiest.
  const order = [...courses].sort((a, b) => a.bundles.length - b.bundles.length)

  let states = [{ picks: [], slots: [...fixed], meetings: fixedMeetings, unplaced: [] }]
  for (const course of order) {
    const next = []
    for (const state of states) {
      for (const bundle of course.bundles) {
        const meetings = bundle.flatMap((slot) => slot.meetings)
        if (meetings.some((m) => state.meetings.some((n) => meetingsClash(m, n)))) continue
        next.push({
          picks: [...state.picks, { courseId: course.courseId, code: course.code, slots: bundle }],
          slots: [...state.slots, ...bundle],
          meetings: [...state.meetings, ...meetings],
          unplaced: state.unplaced,
        })
      }
    }
    if (next.length === 0) {
      // Nothing fits in any partial week: leave this course for the Advisor.
      const reason = course.bundles.length
        ? 'Its groups with seats clash with the slots already assigned or the other courses'
        : course.noBundleReason
      states = states.map((s) => ({
        ...s,
        unplaced: [...s.unplaced, { code: course.code, reason }],
      }))
      continue
    }
    const ranked = next.map((state) => ({ state, value: rank(state, preference) }))
    ranked.sort((a, b) => b.value - a.value)
    states = ranked.slice(0, beamWidth).map((item) => item.state)
  }

  const options = []
  const seen = new Set()
  for (const state of states) {
    // A week that places nothing isn't an option; the Advisor assigns by hand.
    if (state.picks.length === 0) continue
    const key = layout(state.picks)
    if (seen.has(key)) continue
    seen.add(key)
    const { score, reasons } = scoreWeek(state.meetings, groupNumbers(state.slots), preference)
    const days = DAY_ORDER.filter((day) => state.meetings.some((m) => m.day === day))
    options.push({
      score,
      reasons,
      daysOnCampus: days,
      daysOff: DAY_ORDER.filter((day) => !days.includes(day)),
      picks: state.picks.sort((a, b) => a.code.localeCompare(b.code)),
      unplaced: state.unplaced,
    })
    if (options.length === maxOptions) break
  }
  return options
}
