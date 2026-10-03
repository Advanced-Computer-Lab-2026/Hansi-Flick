import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { DAY_LABELS, SLOT_TYPE_LABELS, SLOT_TYPES } from '@/constants'

const COMPONENTS = [
  [SLOT_TYPES.LECTURE, 'lectureHours'],
  [SLOT_TYPES.TUTORIAL, 'tutorialHours'],
  [SLOT_TYPES.LAB, 'labHours'],
]

// One registered course's assigned lecture, tutorial and lab details (req 33).
// A component the course needs but the schedule lacks shows as not assigned.
export default function CourseDetailsDialog({ entry, onOpenChange }) {
  const course = entry?.course
  const rows = course
    ? COMPONENTS.flatMap(([type, hoursField]) => {
        const slots = entry.slots.filter((slot) => slot.slotType === type)
        if (slots.length) return slots.map((slot) => ({ type, slot }))
        return course[hoursField] > 0 ? [{ type, slot: null }] : []
      })
    : []

  return (
    <Dialog open={Boolean(entry)} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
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
            <table className="w-full border-t border-foreground text-sm">
              <thead>
                <tr className="border-b">
                  {['Type', 'Group', 'Day', 'Time', 'Room'].map((heading) => (
                    <th
                      key={heading}
                      scope="col"
                      className="py-2.5 pr-4 text-left text-xs font-normal text-muted-foreground"
                    >
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map(({ type, slot }) => (
                  <tr key={slot?._id ?? type} className="border-b">
                    <td className="py-3 pr-4">{SLOT_TYPE_LABELS[type]}</td>
                    {slot ? (
                      <>
                        <td className="py-3 pr-4 font-mono">{slot.groupNumber}</td>
                        <td className="py-3 pr-4">{DAY_LABELS[slot.day]}</td>
                        <td className="py-3 pr-4 font-mono">
                          {slot.startTime}–{slot.endTime}
                        </td>
                        <td className="py-3 font-mono">{slot.room}</td>
                      </>
                    ) : (
                      <td colSpan={4} className="py-3 text-warning-foreground">
                        Not assigned yet
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
