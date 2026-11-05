import {
  DAY_LABELS,
  DAY_ORDER,
  MEETING_FREQUENCIES,
  meetingFrequencyLabel,
  formatTimeRange,
} from '@/constants'

// Owner: Goda. Shared by the schedule and template pages (reqs 28–34, 49).

// A group (slot) can meet more than once a week. Calendars get one item per meeting;
// selecting, capacity and seats stay per group.
export const entryCalendarItems = (course, slots) =>
  slots.flatMap((slot) =>
    slot.meetings.map((meeting, index) => ({
      ...meeting,
      id: `${slot._id}-${index}`,
      slotType: slot.slotType,
      groupNumber: slot.groupNumber,
      courseCode: course.code,
      courseName: course.name,
    })),
  )

// A formatted schedule's meetings in the shape WeekCalendar expects.
export const toCalendarSlots = (schedule) =>
  schedule.entries.flatMap((entry) => entryCalendarItems(entry.course, entry.slots))

// Days of the GUC week with no classes (every meeting counts).
export const daysOff = (schedule) => {
  const busy = new Set(
    schedule.entries.flatMap((entry) =>
      entry.slots.flatMap((slot) => slot.meetings.map((meeting) => meeting.day)),
    ),
  )
  return DAY_ORDER.filter((day) => !busy.has(day))
}

// "Saturday 3:45 PM–5:15 PM, H12 (every other week, odd weeks)"
export const describeMeeting = (meeting) =>
  `${DAY_LABELS[meeting.day]} ${formatTimeRange(meeting.startTime, meeting.endTime)}, ${meeting.room}${
    meeting.frequency === MEETING_FREQUENCIES.BIWEEKLY
      ? ` (${meetingFrequencyLabel(meeting).toLowerCase()})`
      : ''
  }`

export const formatDate = (value) =>
  value
    ? new Date(value).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
    : null
