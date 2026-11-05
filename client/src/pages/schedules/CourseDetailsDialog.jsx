import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DAY_LABELS,
  SLOT_TYPE_LABELS,
  SLOT_TYPES,
  meetingFrequencyLabel,
  formatTimeRange,
} from '@/constants'

const COMPONENTS = [
  [SLOT_TYPES.LECTURE, 'lectureHours'],
  [SLOT_TYPES.TUTORIAL, 'tutorialHours'],
  [SLOT_TYPES.LAB, 'labHours'],
]

// One registered course's assigned lecture, tutorial and lab details (req 33): a row
// per meeting, so a group that meets twice a week shows both. A component the
// course needs but the schedule lacks shows as not assigned.
export default function CourseDetailsDialog({ entry, onOpenChange }) {
  const course = entry?.course
  const rows = course
    ? COMPONENTS.flatMap(([type, hoursField]) => {
        const slots = entry.slots.filter((slot) => slot.slotType === type)
        if (slots.length) {
          return slots.flatMap((slot) =>
            slot.meetings.map((meeting, index) => ({
              key: `${slot._id}-${index}`,
              type,
              slot,
              meeting,
            })),
          )
        }
        return course[hoursField] > 0 ? [{ key: type, type, slot: null }] : []
      })
    : []

  return (
    <Dialog open={Boolean(entry)} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl">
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
                  {['Type', 'Group', 'Day', 'Time', 'Room', 'How often'].map((heading) => (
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
                {rows.map(({ key, type, slot, meeting }) => (
                  <tr key={key} className="border-b">
                    <td className="py-3 pr-4">{SLOT_TYPE_LABELS[type]}</td>
                    {slot ? (
                      <>
                        <td className="py-3 pr-4 font-mono">{slot.groupNumber}</td>
                        <td className="py-3 pr-4">{DAY_LABELS[meeting.day]}</td>
                        <td className="py-3 pr-4 font-mono">
                          {formatTimeRange(meeting.startTime, meeting.endTime)}
                        </td>
                        <td className="py-3 pr-4 font-mono">{meeting.room}</td>
                        <td className="py-3">{meetingFrequencyLabel(meeting)}</td>
                      </>
                    ) : (
                      <td colSpan={5} className="py-3 text-warning-foreground">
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
