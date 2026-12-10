import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DAYS, PREFERENCE_CATEGORIES, SLOT_TYPES, meetingsClash } from '../constants/index.js'
import { courseBundles, findOptions, noBundleReason, scoreWeek } from './auto-scheduler.js'

const { LECTURE, TUTORIAL, LAB } = SLOT_TYPES
let nextId = 1
const meeting = (day, slotNumber) => {
  const times = [
    null,
    ['08:15', '09:45'],
    ['10:00', '11:30'],
    ['11:45', '13:15'],
    ['13:45', '15:15'],
    ['15:45', '17:15'],
  ]
  return {
    day,
    startTime: times[slotNumber][0],
    endTime: times[slotNumber][1],
    frequency: 'weekly',
  }
}
const slot = (slotType, groupNumber, meetings, { lectureGroup, seatsLeft = 5 } = {}) => ({
  _id: `s${nextId++}`,
  slotType,
  groupNumber,
  lectureGroup: slotType === LECTURE ? undefined : lectureGroup,
  seatsLeft,
  meetings,
})

// One course: lecture groups 1 (Sunday) and 2 (Thursday); tutorials 1-2 belong to
// lecture group 1, tutorials 3-4 to group 2.
const lecture1 = slot(LECTURE, 1, [meeting(DAYS.SUNDAY, 1)])
const lecture2 = slot(LECTURE, 2, [meeting(DAYS.THURSDAY, 1)])
const tut1 = slot(TUTORIAL, 1, [meeting(DAYS.SUNDAY, 2)], { lectureGroup: 1 })
const tut2 = slot(TUTORIAL, 2, [meeting(DAYS.MONDAY, 2)], { lectureGroup: 1, seatsLeft: 0 })
const tut3 = slot(TUTORIAL, 3, [meeting(DAYS.THURSDAY, 2)], { lectureGroup: 2 })
const tut4 = slot(TUTORIAL, 4, [meeting(DAYS.THURSDAY, 1)], { lectureGroup: 2 })
const courseSlots = [lecture1, lecture2, tut1, tut2, tut3, tut4]

test('courseBundles keeps lecture groups together, skips full groups and inner clashes', () => {
  const bundles = courseBundles({
    missingTypes: [LECTURE, TUTORIAL],
    slots: courseSlots,
    assigned: [],
  })
  const names = bundles
    .map((b) => b.map((s) => `${s.slotType[0]}${s.groupNumber}`).join('+'))
    .sort()
  // tut2 is full; tut4 clashes with lecture 2; tutorials never pair with the other lecture group.
  assert.deepEqual(names, ['l1+t1', 'l2+t3'])
})

test('courseBundles respects slots already assigned to the course', () => {
  const bundles = courseBundles({
    missingTypes: [TUTORIAL],
    slots: courseSlots,
    assigned: [lecture2],
  })
  assert.deepEqual(bundles.map((b) => b[0].groupNumber).sort(), [3, 4])
  assert.deepEqual(courseBundles({ missingTypes: [], slots: courseSlots, assigned: [] }), [])
})

test('tutorial and lab of a course must be the same group', () => {
  const lab1 = slot(LAB, 1, [meeting(DAYS.MONDAY, 4)], { lectureGroup: 1 })
  const lab3 = slot(LAB, 3, [meeting(DAYS.MONDAY, 5)], { lectureGroup: 2 })
  const bundles = courseBundles({
    missingTypes: [TUTORIAL, LAB],
    slots: [tut1, tut3, lab1, lab3],
    assigned: [],
  })
  assert.deepEqual(
    bundles.map((b) => b.map((s) => s.groupNumber)),
    [
      [1, 1],
      [3, 3],
    ],
  )
})

test('scoreWeek weighs categories by the student’s ranking and explains each one', () => {
  const week = [meeting(DAYS.SUNDAY, 1), meeting(DAYS.THURSDAY, 3)]
  const preference = {
    desiredDaysOff: [DAYS.THURSDAY],
    avoidedTimeRanges: [{ startTime: '08:00', endTime: '10:00' }],
    priorities: [PREFERENCE_CATEGORIES.AVOIDED_TIME_RANGES, PREFERENCE_CATEGORIES.DESIRED_DAYS_OFF],
  }
  const { score, reasons } = scoreWeek(week, [], preference)
  // Days off (weight 1): 0. Avoided times (weight 2): 1 of 2 meetings in range -> 0.5.
  assert.equal(score, Math.round(((1 * 0 + 2 * 0.5) / 3) * 100))
  assert.deepEqual(
    reasons.map((r) => [r.met, r.text]),
    [
      // Ranked first by the student, so listed first.
      [false, '1 class at 8:00 AM–10:00 AM'],
      [false, 'Classes on Thursday'],
    ],
  )
  assert.equal(scoreWeek(week, [], null).score, null)
})

test('findOptions puts the week that keeps the desired day off first and never clashes', () => {
  const course = {
    courseId: 'c1',
    code: 'CSEN 701',
    bundles: courseBundles({ missingTypes: [LECTURE, TUTORIAL], slots: courseSlots, assigned: [] }),
  }
  const fixed = [slot(LECTURE, 1, [meeting(DAYS.MONDAY, 1)])]
  const options = findOptions({
    courses: [course],
    fixed,
    preference: { desiredDaysOff: [DAYS.THURSDAY] },
  })
  assert.equal(options.length, 2)
  assert.equal(options[0].score, 100)
  assert.deepEqual(
    options[0].picks[0].slots.map((s) => s.groupNumber),
    [1, 1],
  )
  assert.ok(options[0].daysOff.includes(DAYS.THURSDAY))
  for (const option of options) {
    const all = [...fixed, ...option.picks.flatMap((p) => p.slots)].flatMap((s) => s.meetings)
    for (let i = 0; i < all.length; i += 1) {
      for (let j = i + 1; j < all.length; j += 1) assert.equal(meetingsClash(all[i], all[j]), false)
    }
  }
})

test('findOptions leaves a course that cannot fit for the Advisor, with the reason', () => {
  const fits = {
    courseId: 'c1',
    code: 'CSEN 801',
    bundles: [[slot(LECTURE, 1, [meeting(DAYS.TUESDAY, 1)])]],
  }
  const blocked = {
    courseId: 'c2',
    code: 'DMET 501',
    bundles: [[slot(LECTURE, 1, [meeting(DAYS.MONDAY, 1)])]],
  }
  const fixed = [slot(LECTURE, 9, [meeting(DAYS.MONDAY, 1)])]
  const options = findOptions({ courses: [fits, blocked], fixed, preference: null })
  assert.equal(options.length, 1)
  assert.deepEqual(
    options[0].picks.map((p) => p.code),
    ['CSEN 801'],
  )
  assert.deepEqual(options[0].unplaced, [
    {
      code: 'DMET 501',
      reason: 'Its groups with seats clash with the slots already assigned or the other courses',
    },
  ])
})

test('findOptions returns no option when nothing at all can be placed', () => {
  const blocked = {
    courseId: 'c2',
    code: 'DMET 501',
    bundles: [[slot(LECTURE, 1, [meeting(DAYS.MONDAY, 1)])]],
  }
  const full = {
    courseId: 'c3',
    code: 'DMET 502',
    bundles: [],
    noBundleReason: 'No lecture group has seats left',
  }
  const options = findOptions({
    courses: [blocked, full],
    fixed: [slot(LECTURE, 9, [meeting(DAYS.MONDAY, 1)])],
    preference: { desiredDaysOff: [DAYS.THURSDAY] },
  })
  assert.deepEqual(options, [])
})

test('noBundleReason says whether seats or the lecture group are the problem', () => {
  const fullLecture = slot(LECTURE, 1, [meeting(DAYS.SUNDAY, 1)], { seatsLeft: 0 })
  assert.equal(
    noBundleReason({ missingTypes: [LECTURE, TUTORIAL], slots: [fullLecture, tut1] }),
    'No lecture group has seats left',
  )
  // Lecture group 2 is assigned; only tutorials of lecture group 1 have seats.
  const bundles = courseBundles({ missingTypes: [TUTORIAL], slots: [tut1], assigned: [lecture2] })
  assert.deepEqual(bundles, [])
  assert.match(noBundleReason({ missingTypes: [TUTORIAL], slots: [tut1] }), /lecture group/)
})

test('several avoided time ranges count as one category, not one each', () => {
  // Days off ranked first (weight 2), avoided times second (weight 1), four ranges.
  const preference = {
    desiredDaysOff: [DAYS.THURSDAY],
    avoidedTimeRanges: [
      { startTime: '08:00', endTime: '09:00' },
      { startTime: '15:30', endTime: '17:30' },
      { day: DAYS.SUNDAY, startTime: '08:00', endTime: '10:00' },
      { startTime: '16:00', endTime: '17:00' },
    ],
    priorities: [PREFERENCE_CATEGORIES.DESIRED_DAYS_OFF, PREFERENCE_CATEGORIES.AVOIDED_TIME_RANGES],
  }
  // Thursday off, but each range catches one of the two classes (0.5 each).
  const keepsDayOff = scoreWeek([meeting(DAYS.SUNDAY, 1), meeting(DAYS.MONDAY, 5)], [], preference)
  // Classes on Thursday, none in any avoided range.
  const losesDayOff = scoreWeek(
    [meeting(DAYS.SUNDAY, 3), meeting(DAYS.THURSDAY, 3)],
    [],
    preference,
  )
  // (2 x 1 + 1 x 0.5) / 3 and (2 x 0 + 1 x 1) / 3. Counting each range separately
  // would have made both 67, ignoring the student's ranking.
  assert.equal(keepsDayOff.score, 83)
  assert.equal(losesDayOff.score, 33)
  assert.equal(keepsDayOff.reasons.length, 5, 'one line per range is still shown')
})

test('two different weeks at the same times are both kept as options', () => {
  // Course A and course B can each meet Sunday 8:15 or Monday 10:00.
  const a = {
    courseId: 'a',
    code: 'AAAA 101',
    bundles: [
      [slot(LECTURE, 1, [meeting(DAYS.SUNDAY, 1)])],
      [slot(LECTURE, 2, [meeting(DAYS.MONDAY, 2)])],
    ],
  }
  const b = {
    courseId: 'b',
    code: 'BBBB 101',
    bundles: [
      [slot(LECTURE, 1, [meeting(DAYS.SUNDAY, 1)])],
      [slot(LECTURE, 2, [meeting(DAYS.MONDAY, 2)])],
    ],
  }
  const options = findOptions({ courses: [a, b], fixed: [], preference: null })
  assert.equal(options.length, 2)
})
