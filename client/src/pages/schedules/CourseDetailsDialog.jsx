import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import WeekCalendar from '@/components/WeekCalendar'
import { SLOT_TYPE_LABELS, SLOT_TYPES } from '@/constants'
import { entryCalendarItems } from './schedule-helpers'

const COMPONENTS = [
  [SLOT_TYPES.LECTURE, 'lectureHours'],
  [SLOT_TYPES.TUTORIAL, 'tutorialHours'],
  [SLOT_TYPES.LAB, 'labHours'],
]

// One registered course's assigned lecture, tutorial and lab (req 33) as a mini week:
// only this course's classes, each block showing its group, room and odd/even weeks.
// A component the course needs but the schedule lacks is listed as not assigned.
export default function CourseDetailsDialog({ entry, onOpenChange }) {
  const course = entry?.course
  const missing = course
    ? COMPONENTS.filter(
        ([type, hoursField]) =>
          course[hoursField] > 0 && !entry.slots.some((slot) => slot.slotType === type),
      ).map(([type]) => SLOT_TYPE_LABELS[type])
    : []

  return (
    <Dialog open={Boolean(entry)} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-4xl">
        {course && (
          <>
            <DialogHeader>
              <DialogTitle className="flex flex-wrap items-baseline gap-3 text-xl">
                <span className="font-mono">{course.code}</span>
                <span>{course.name}</span>
              </DialogTitle>
              <DialogDescription>
                {course.creditHours} credit hours
                {entry.instructors.length > 0 && ` · ${entry.instructors.join(', ')}`}
              </DialogDescription>
            </DialogHeader>
            <WeekCalendar
              slots={entryCalendarItems(course, entry.slots)}
              caption={`${course.code} classes each week`}
              showDaysOff={false}
            />
            {missing.length > 0 && (
              <p className="text-sm text-warning-foreground">
                Not assigned yet: {missing.join(', ')}
              </p>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
