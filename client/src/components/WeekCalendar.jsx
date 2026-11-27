import {
  DAY_LABELS,
  DAY_ORDER,
  MEETING_FREQUENCIES,
  MEETING_WEEKS,
  MEETING_WEEKS_LABELS,
  SLOT_TYPE_LABELS,
  TIME_SLOTS,
  meetingFrequencyLabel,
  meetingsClash,
  formatTimeRange,
} from '@/constants'
import { cn } from '@/lib/utils'

// Full class names so Tailwind generates them (course colors from theme.css).
const COURSE_COLORS = [
  'bg-course-1 text-course-1-foreground',
  'bg-course-2 text-course-2-foreground',
  'bg-course-3 text-course-3-foreground',
  'bg-course-4 text-course-4-foreground',
  'bg-course-5 text-course-5-foreground',
]

// Which of the five GUC slots a class starting at `startTime` falls in.
const slotIndexFor = (startTime) =>
  TIME_SLOTS.findIndex((slot) => startTime >= slot.startTime && startTime < slot.endTime)

// The Saturday-Thursday week with the five GUC slots. Each course keeps one color,
// days without classes are marked off, and two classes in one cell show as a clash
// unless they alternate (one in odd weeks, the other in even weeks).
//
// `slots` holds one item per class MEETING: a group that meets twice a week is two
// items (same courseCode, slotType and groupNumber, different day or time). Give
// every item a unique `id`, and `frequency: 'biweekly'` plus `weeks: 'odd' | 'even'`
// for every-other-week ones.
//
//   <WeekCalendar
//     caption="Winter 2026 schedule"
//     slots={[{ id: 'slotId-0', day: 'sunday', startTime: '10:00', endTime: '11:30', courseCode: 'CSEN 701',
//               courseName: 'Embedded System Architecture', slotType: 'tutorial', room: 'C7.201',
//               groupNumber: 1, frequency: 'weekly' }]}
//   />
//
// size="compact" is the small "week at a glance" version for workspace pages.
// markClashes={false} is for views that show alternatives side by side (all groups
// of an offering), where two classes in one cell are not a clash.
// showDaysOff={false} is for views of part of a week (one course's classes), where a
// day without classes is not a day off.
export default function WeekCalendar({
  slots = [],
  caption = 'Weekly schedule',
  size = 'full',
  markClashes = true,
  showDaysOff = true,
}) {
  const compact = size === 'compact'
  const courseCodes = [...new Set(slots.map((slot) => slot.courseCode))].sort()
  const colorOf = (code) => COURSE_COLORS[courseCodes.indexOf(code) % COURSE_COLORS.length]
  const daysWithClasses = new Set(slots.map((slot) => slot.day))
  const offTimes = slots.filter((slot) => slotIndexFor(slot.startTime) === -1)

  const cellSlots = (day, row) =>
    slots.filter((slot) => slot.day === day && slotIndexFor(slot.startTime) === row)

  return (
    <div className="flex flex-col gap-3">
      <div className="overflow-x-auto">
        <table className="w-full min-w-2xl table-fixed border-separate border-spacing-1.5 text-xs">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr>
              <th scope="col" className="w-24 pb-1 text-left font-medium">
                Day
              </th>
              {TIME_SLOTS.map((timeSlot) => (
                <th key={timeSlot.number} scope="col" className="pb-1 text-left font-medium">
                  <span className="block">Slot {timeSlot.number}</span>
                  <span className="font-mono font-normal text-muted-foreground">
                    {formatTimeRange(timeSlot.startTime, timeSlot.endTime)}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {DAY_ORDER.map((day) => {
              const off = showDaysOff && !daysWithClasses.has(day)
              return (
                <tr key={day}>
                  <th
                    scope="row"
                    className={cn(
                      'pt-1.5 text-left align-top font-medium',
                      off ? 'text-muted-foreground' : 'text-foreground',
                    )}
                  >
                    {compact ? DAY_LABELS[day].slice(0, 3) : DAY_LABELS[day]}
                    {off && <span className="block font-normal">Off</span>}
                  </th>
                  {TIME_SLOTS.map((timeSlot, index) => {
                    const here = cellSlots(day, index)
                    return (
                      <td
                        key={timeSlot.number}
                        className={cn(
                          'rounded-md align-top',
                          compact ? 'h-12' : 'h-20',
                          here.length === 0 &&
                            (off ? 'bg-muted' : 'border border-dashed border-border'),
                        )}
                      >
                        <div className="flex h-full flex-col gap-1">
                          {here.map((slot, index) => (
                            <ClassBlock
                              key={slot.id ?? `${slot.courseCode}-${slot.slotType}-${index}`}
                              slot={slot}
                              color={colorOf(slot.courseCode)}
                              compact={compact}
                              clash={
                                markClashes &&
                                here.some((other) => other !== slot && meetingsClash(slot, other))
                              }
                            />
                          ))}
                        </div>
                      </td>
                    )
                  })}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {offTimes.length > 0 && (
        <p className="text-xs text-muted-foreground">
          Outside the standard slots:{' '}
          {offTimes
            .map(
              (slot) =>
                `${slot.courseCode} ${SLOT_TYPE_LABELS[slot.slotType]}, ${DAY_LABELS[slot.day]} ${formatTimeRange(slot.startTime, slot.endTime)}`,
            )
            .join('; ')}
        </p>
      )}
    </div>
  )
}

// "Odd weeks" or "Even weeks": short enough for a calendar block.
const weeksLabel = (slot) => {
  const label = MEETING_WEEKS_LABELS[slot.weeks ?? MEETING_WEEKS.ODD]
  return label.charAt(0).toUpperCase() + label.slice(1)
}

function ClassBlock({ slot, color, compact, clash }) {
  const everyOtherWeek = slot.frequency === MEETING_FREQUENCIES.BIWEEKLY
  const frequencyText = everyOtherWeek ? ` · ${meetingFrequencyLabel(slot).toLowerCase()}` : ''
  return (
    <div
      className={cn(
        'flex min-h-0 flex-1 flex-col justify-between gap-0.5 rounded-md px-2 py-1.5',
        color,
        everyOtherWeek && 'border border-dashed border-current',
        clash && 'ring-2 ring-destructive',
      )}
      title={`${slot.courseCode} ${slot.courseName ?? ''} · ${SLOT_TYPE_LABELS[slot.slotType]} · ${slot.room}${frequencyText}`}
    >
      <span className="font-mono font-medium">
        {slot.courseCode}
        {clash && <span className="ml-1 font-sans font-semibold">Clash</span>}
      </span>
      {!compact && slot.courseName && <span className="truncate">{slot.courseName}</span>}
      <span className="truncate">
        {SLOT_TYPE_LABELS[slot.slotType]}
        {!compact && slot.groupNumber != null && ` ${slot.groupNumber}`} · {slot.room}
      </span>
      {everyOtherWeek && <span className="truncate text-xs">{weeksLabel(slot)}</span>}
    </div>
  )
}
