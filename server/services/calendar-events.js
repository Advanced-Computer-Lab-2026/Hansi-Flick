import {
  DAY_LABELS,
  DAYS,
  MEETING_FREQUENCIES,
  MEETING_WEEKS,
  SLOT_TYPE_LABELS,
  UNIVERSITY_TIME_ZONE,
  formatTimeRange,
} from '../constants/index.js'

// Owner: Goda (req 116). Turns a processed schedule into recurring calendar events.
// Pure functions, no database or network, so they are unit-tested on their own.

const DAY_MS = 24 * 60 * 60 * 1000

// JavaScript weekday numbers (Sunday = 0) for the GUC teaching days.
const WEEKDAY = {
  [DAYS.SUNDAY]: 0,
  [DAYS.MONDAY]: 1,
  [DAYS.TUESDAY]: 2,
  [DAYS.WEDNESDAY]: 3,
  [DAYS.THURSDAY]: 4,
  [DAYS.SATURDAY]: 6,
}

// A date's calendar day in Cairo, as midnight UTC of that day (safe to add days to).
export function cairoDay(date) {
  const [year, month, day] = new Intl.DateTimeFormat('en-CA', { timeZone: UNIVERSITY_TIME_ZONE })
    .format(new Date(date))
    .split('-')
    .map(Number)
  return new Date(Date.UTC(year, month - 1, day))
}

const isoDay = (day) => day.toISOString().slice(0, 10)

// The first date a meeting happens in the teaching period, or null if it never does.
// GUC weeks start on Saturday, and the week teaching starts in is week 1 (odd), so an
// odd-weeks meeting falls in weeks 1, 3, 5, ... and an even-weeks one in 2, 4, 6, ...
export function firstMeetingDay(meeting, teachingStart, teachingEnd) {
  const start = cairoDay(teachingStart)
  const end = cairoDay(teachingEnd)
  const weekStart = new Date(start.getTime() - ((start.getUTCDay() + 1) % 7) * DAY_MS)
  let day = new Date(weekStart.getTime() + ((WEEKDAY[meeting.day] + 1) % 7) * DAY_MS)
  if (day < start) day = new Date(day.getTime() + 7 * DAY_MS)

  if (meeting.frequency === MEETING_FREQUENCIES.BIWEEKLY) {
    const week = Math.floor((day - weekStart) / (7 * DAY_MS)) + 1
    const wantOdd = (meeting.weeks ?? MEETING_WEEKS.ODD) === MEETING_WEEKS.ODD
    if ((week % 2 === 1) !== wantOdd) day = new Date(day.getTime() + 7 * DAY_MS)
  }
  return day <= end ? day : null
}

const howOften = (meeting) =>
  meeting.frequency === MEETING_FREQUENCIES.BIWEEKLY
    ? `every other week (${meeting.weeks ?? MEETING_WEEKS.ODD} weeks)`
    : 'every week'

// One recurring event per class meeting of the schedule, in Cairo time, repeating
// every week (or every other week) until the last teaching day. Each event carries the
// course code and name, slot type, time, room and instructors when known.
export function buildCalendarEvents(schedule, term) {
  const until = `${isoDay(cairoDay(term.teachingEnd)).replaceAll('-', '')}T235959Z`
  const events = []
  for (const entry of schedule.entries ?? []) {
    const { course } = entry
    const instructors = (entry.offering?.instructors ?? entry.instructors ?? []).filter(Boolean)
    for (const slot of entry.slots ?? []) {
      const slotLabel = `${SLOT_TYPE_LABELS[slot.slotType]} ${slot.groupNumber}`
      for (const meeting of slot.meetings ?? []) {
        const first = firstMeetingDay(meeting, term.teachingStart, term.teachingEnd)
        if (!first) continue
        const date = isoDay(first)
        const interval = meeting.frequency === MEETING_FREQUENCIES.BIWEEKLY ? 2 : 1
        const time = `${DAY_LABELS[meeting.day]} ${formatTimeRange(meeting.startTime, meeting.endTime)}, ${howOften(meeting)}`
        events.push({
          summary: `${course.code} ${course.name} (${slotLabel})`,
          location: meeting.room,
          description: [
            `Course: ${course.code} ${course.name}`,
            `Slot: ${slotLabel}`,
            `Time: ${time}`,
            `Room: ${meeting.room}`,
            ...(instructors.length ? [`Instructor: ${instructors.join(', ')}`] : []),
            '',
            'Added by GUC Schedule Management. Sync again after a schedule change.',
          ].join('\n'),
          start: { dateTime: `${date}T${meeting.startTime}:00`, timeZone: UNIVERSITY_TIME_ZONE },
          end: { dateTime: `${date}T${meeting.endTime}:00`, timeZone: UNIVERSITY_TIME_ZONE },
          recurrence: [`RRULE:FREQ=WEEKLY;INTERVAL=${interval};UNTIL=${until}`],
          // Shown on the page before syncing (not sent to the calendar).
          preview: {
            courseCode: course.code,
            courseName: course.name,
            slot: slotLabel,
            time,
            // The page shows these as separate columns (day, time, odd/even weeks).
            day: DAY_LABELS[meeting.day],
            timeRange: formatTimeRange(meeting.startTime, meeting.endTime),
            weeks:
              meeting.frequency === MEETING_FREQUENCIES.BIWEEKLY
                ? (meeting.weeks ?? MEETING_WEEKS.ODD)
                : null,
            firstDate: date,
            room: meeting.room,
            instructors,
          },
        })
      }
    }
  }
  return events.sort((a, b) => a.start.dateTime.localeCompare(b.start.dateTime))
}
