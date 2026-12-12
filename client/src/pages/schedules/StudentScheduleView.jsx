import { useEffect, useState } from 'react'
import { CalendarX } from 'lucide-react'
import { toast } from 'sonner'
import EmptyState from '@/components/EmptyState'
import StatusBadge from '@/components/StatusBadge'
import { Skeleton } from '@/components/ui/skeleton'
import api, { getErrorMessage } from '@/lib/api'
import ScheduleOverview from './ScheduleOverview'

// Owner: Goda (req 31). A student's schedule for advisors, coordinators and
// administrators (read-only), at any stage. Made to sit in a Student Workspace tab:
//   <StudentScheduleView studentId={id} />
// termId (optional) shows that term instead of the current one; compact shows only
// the week (Layal, slot assignment).
export default function StudentScheduleView({ studentId, termId, compact = false }) {
  const [loaded, setLoaded] = useState({ id: null, data: null })

  useEffect(() => {
    let cancelled = false
    api
      .get(`/schedules/students/${studentId}`, {
        params: termId ? { term: termId } : undefined,
      })
      .then(({ data }) => !cancelled && setLoaded({ id: studentId, data }))
      .catch((error) => !cancelled && toast.error(getErrorMessage(error)))
    return () => {
      cancelled = true
    }
  }, [studentId, termId])

  const data = loaded.id === studentId ? loaded.data : null
  if (!data) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-20 w-full" />
        <Skeleton className="h-96 w-full" />
      </div>
    )
  }

  if (!data.schedule) {
    return (
      <div className="rounded-xl border bg-card">
        <EmptyState
          icon={CalendarX}
          title={`No schedule for ${data.term.label}`}
          description={`${data.student.fullName} has no schedule in this term yet.`}
        />
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      {!compact && (
        <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
          <span>{data.term.label}</span>
          <StatusBadge status={data.schedule.status} />
          <span>Version {data.schedule.version}</span>
        </div>
      )}
      <ScheduleOverview
        compact={compact}
        schedule={data.schedule}
        caption={`${data.student.fullName}'s ${data.term.label} schedule`}
      />
    </div>
  )
}
