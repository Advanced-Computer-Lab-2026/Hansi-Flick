import { useEffect, useState } from 'react'
import { CalendarClock, CalendarX } from 'lucide-react'
import { toast } from 'sonner'
import EmptyState from '@/components/EmptyState'
import PageHeader from '@/components/PageHeader'
import StatusBadge from '@/components/StatusBadge'
import { Skeleton } from '@/components/ui/skeleton'
import { SCHEDULE_STATUS } from '@/constants'
import api, { getErrorMessage } from '@/lib/api'
import ScheduleOverview from './ScheduleOverview'
import { formatDate } from './schedule-helpers'

// Owner: Goda (reqs 31–33, 49). The logged-in student's schedule for the current term.
export default function MySchedulePage() {
  const [data, setData] = useState(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    api
      .get('/schedules/me')
      .then(({ data: result }) => setData(result))
      .catch((error) => {
        toast.error(getErrorMessage(error))
        setFailed(true)
      })
  }, [])

  const schedule = data?.schedule
  const isFinal = schedule?.status === SCHEDULE_STATUS.PROCESSED

  return (
    <>
      <PageHeader
        title="My schedule"
        meta={
          data && (
            <>
              <span>{data.term.label}</span>
              {schedule && <StatusBadge status={schedule.status} />}
              {isFinal && schedule.processedAt && (
                <span>Final since {formatDate(schedule.processedAt)}</span>
              )}
            </>
          )
        }
      />

      {!data && !failed && (
        <div className="flex flex-col gap-4">
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-96 w-full" />
        </div>
      )}

      {failed && (
        <div className="rounded-xl border bg-card">
          <EmptyState
            title="Your schedule couldn't be loaded"
            description="Check your connection and refresh the page."
          />
        </div>
      )}

      {data?.visibility === 'none' && (
        <div className="rounded-xl border bg-card">
          <EmptyState
            icon={CalendarX}
            title={`No schedule for ${data.term.label} yet`}
            description="Your schedule appears here once it has been assigned to you."
          />
        </div>
      )}

      {data?.visibility === 'notReady' && (
        <div className="rounded-xl border bg-card">
          <EmptyState
            icon={CalendarClock}
            title="Your schedule is being prepared"
            description="Your advisor is still building it. You'll see it here once it's ready for your review."
          />
        </div>
      )}

      {schedule && (
        <>
          {!isFinal && (
            <p
              role="status"
              className="rounded-lg bg-course-4 px-4 py-3 text-sm text-course-4-foreground"
            >
              This schedule is ready for your review but not final yet. It may still change before
              it's processed.
            </p>
          )}
          <ScheduleOverview schedule={schedule} caption={`My ${data.term.label} schedule`} />
        </>
      )}
    </>
  )
}
