import { useEffect, useState } from 'react'
import { CalendarX, Repeat } from 'lucide-react'
import { toast } from 'sonner'
import EmptyState from '@/components/EmptyState'
import PageHeader from '@/components/PageHeader'
import WeekCalendar from '@/components/WeekCalendar'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { DAY_LABELS } from '@/constants'
import api, { getErrorMessage } from '@/lib/api'
import { daysOff, formatDate, toCalendarSlots } from './schedule-helpers'

// Owner: Goda (req 34). The groups a normal student could swap into: same term and
// exactly the same courses, each with its complete weekly schedule, next to the
// student's own group for comparison.
export default function ScheduleSwapPage() {
  const [data, setData] = useState(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    api
      .get('/schedules/me/swap-groups')
      .then(({ data: result }) => setData(result))
      .catch((error) => {
        toast.error(getErrorMessage(error))
        setFailed(true)
      })
  }, [])

  const current = data?.current

  return (
    <>
      <PageHeader
        title="Schedule swap"
        meta={
          data && (
            <>
              <span>{data.term.label}</span>
              {current?.studyGroup != null && <span>You are in group {current.studyGroup}</span>}
              {data.term.swapDeadline && (
                <span>Swap deadline {formatDate(data.term.swapDeadline)}</span>
              )}
            </>
          )
        }
      />

      {!data && !failed && <Skeleton className="h-96 w-full" />}

      {failed && (
        <div className="rounded-xl border bg-card">
          <EmptyState
            title="Swap groups couldn't be loaded"
            description="Check your connection and refresh the page."
          />
        </div>
      )}

      {data && !data.eligible && (
        <div className="rounded-xl border bg-card">
          <EmptyState
            icon={CalendarX}
            title="No final schedule yet"
            description={`You can compare swap groups once your ${data.term.label} schedule is processed.`}
          />
        </div>
      )}

      {data?.eligible && data.groups.length === 0 && (
        <div className="rounded-xl border bg-card">
          <EmptyState
            icon={Repeat}
            title="No other group has exactly your courses"
            description="A whole-schedule swap is only possible into a group with the same courses as yours, with nothing extra or missing."
          />
        </div>
      )}

      {data?.eligible && data.groups.length > 0 && (
        <>
          <p className="text-sm text-muted-foreground">
            {data.groups.length === 1 ? 'This group has' : 'These groups have'} exactly your
            courses, so a whole-schedule swap into {data.groups.length === 1 ? 'it' : 'any of them'}{' '}
            keeps the same subjects. Compare their weeks with yours.
          </p>
          <Tabs defaultValue={`group-${data.groups[0].studyGroup}`}>
            <TabsList>
              <TabsTrigger value="mine">Your group ({current.studyGroup ?? '–'})</TabsTrigger>
              {data.groups.map((group) => (
                <TabsTrigger key={group.templateId} value={`group-${group.studyGroup}`}>
                  Group {group.studyGroup}
                </TabsTrigger>
              ))}
            </TabsList>
            <TabsContent value="mine" className="pt-4">
              <GroupWeek schedule={current} caption="Your current group's weekly schedule" />
            </TabsContent>
            {data.groups.map((group) => (
              <TabsContent
                key={group.templateId}
                value={`group-${group.studyGroup}`}
                className="pt-4"
              >
                <GroupWeek schedule={group} caption={`Group ${group.studyGroup} weekly schedule`} />
              </TabsContent>
            ))}
          </Tabs>
        </>
      )}
    </>
  )
}

function GroupWeek({ schedule, caption }) {
  const off = daysOff(schedule)
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        Days off: {off.length ? off.map((day) => DAY_LABELS[day]).join(', ') : 'none'}
      </p>
      <WeekCalendar slots={toCalendarSlots(schedule)} caption={caption} />
    </div>
  )
}
