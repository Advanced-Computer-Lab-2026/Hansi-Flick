import { DAY_ORDER } from '@/constants'

// Owner: Goda. Shared by the schedule pages (reqs 31–34, 49).

// A formatted schedule's slots in the shape WeekCalendar expects.
export const toCalendarSlots = (schedule) =>
  schedule.entries.flatMap((entry) =>
    entry.slots.map((slot) => ({
      ...slot,
      id: slot._id,
      courseCode: entry.course.code,
      courseName: entry.course.name,
    })),
  )

// Days of the GUC week with no classes.
export const daysOff = (schedule) => {
  const busy = new Set(schedule.entries.flatMap((entry) => entry.slots.map((slot) => slot.day)))
  return DAY_ORDER.filter((day) => !busy.has(day))
}

export const formatDate = (value) =>
  value
    ? new Date(value).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
    : null
