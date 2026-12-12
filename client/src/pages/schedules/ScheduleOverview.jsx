import StatCard, { StatGroup } from '@/components/StatCard'
import WeekCalendar from '@/components/WeekCalendar'
import { DAY_LABELS } from '@/constants'
import RegisteredCourses from './RegisteredCourses'
import { daysOff, toCalendarSlots } from './schedule-helpers'

// One schedule: key numbers, the weekly calendar with days off (req 31) and the
// registered courses with their credit hours (req 32).
// Used by My schedule and by staff through StudentScheduleView.
// compact (Layal): only the week, for pages that already list the courses.
export default function ScheduleOverview({ schedule, caption, compact = false }) {
  const off = daysOff(schedule)
  if (compact) return <WeekCalendar slots={toCalendarSlots(schedule)} caption={caption} />

  return (
    <div className="flex flex-col gap-6">
      <StatGroup>
        <StatCard label="Courses" value={schedule.entries.length} />
        <StatCard label="Credit hours" value={schedule.totalCreditHours} />
        <StatCard
          label="Days off"
          value={off.length ? off.map((day) => DAY_LABELS[day]).join(', ') : 'None'}
        />
        {schedule.studyGroup !== null && <StatCard label="Group" value={schedule.studyGroup} />}
      </StatGroup>

      <section className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold">Week</h2>
        <WeekCalendar slots={toCalendarSlots(schedule)} caption={caption} />
      </section>

      <RegisteredCourses schedule={schedule} />
    </div>
  )
}
