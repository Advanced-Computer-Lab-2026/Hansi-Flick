import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import DataTable from '@/components/DataTable'
import PageHeader from '@/components/PageHeader'
import StatCard, { StatGroup } from '@/components/StatCard'
import StatusBadge from '@/components/StatusBadge'
import { Skeleton } from '@/components/ui/skeleton'
import api, { getErrorMessage } from '@/lib/api'
import {
  STATUS_FILTER_OPTIONS,
  addDays,
  cairoNow,
  displayStatus,
  formatDay,
  groupLabel,
  sessionTime,
  sortSessions,
  termLabel,
} from './make-up-format'

// Owner: Layal (Sprint 3, feature 2). A student's make-up and extra sessions: the ones
// booked for the lecture, tutorial and lab groups in their schedule this term.

const columns = [
  {
    id: 'course',
    accessorFn: (s) => `${s.offering?.course?.code ?? ''} ${groupLabel(s.slot)}`,
    header: 'Group',
    cell: ({ row }) => (
      <div className="flex flex-col">
        <span className="font-mono">{row.original.offering?.course?.code}</span>
        <span className="text-xs text-muted-foreground">
          {row.original.offering?.course?.name} · {groupLabel(row.original.slot)}
        </span>
      </div>
    ),
  },
  {
    id: 'date',
    accessorFn: (s) => `${String(s.date).slice(0, 10)} ${s.startTime}`,
    header: 'Date',
    cell: ({ row }) => formatDay(row.original.date),
  },
  {
    id: 'time',
    accessorFn: sessionTime,
    header: 'Time',
    cell: ({ getValue }) => <span className="font-mono">{getValue()}</span>,
  },
  {
    accessorKey: 'room',
    header: 'Room',
    cell: ({ getValue }) => <span className="font-mono">{getValue()}</span>,
  },
  {
    id: 'reason',
    accessorFn: (s) => s.reason,
    header: 'Reason',
    enableSorting: false,
    cell: ({ row }) => (
      <div className="flex max-w-xs flex-col gap-0.5">
        <span>{row.original.reason}</span>
        {row.original.cancelReason && (
          <span className="text-xs text-muted-foreground">
            Cancelled: {row.original.cancelReason}
          </span>
        )}
      </div>
    ),
  },
  {
    id: 'status',
    accessorFn: (s) => displayStatus(s).key,
    header: 'Status',
    cell: ({ row }) => {
      const { label, tone } = displayStatus(row.original)
      return <StatusBadge label={label} tone={tone} />
    },
  },
]

export default function StudentMakeUps() {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    api
      .get('/make-up-sessions')
      .then(({ data: result }) => active && setData(result))
      .catch(
        (error) => active && toast.error(getErrorMessage(error, 'Could not load make-up sessions')),
      )
      .finally(() => active && setLoading(false))
    return () => {
      active = false
    }
  }, [])

  const now = cairoNow()
  const sessions = sortSessions(data?.sessions ?? [], now)
  const upcoming = sessions.filter((s) => displayStatus(s, now).key === 'upcoming')
  // Every upcoming session from today to 6 days ahead; with none, the next one whenever it is.
  const weekEnd = addDays(now.date, 6)
  const thisWeek = upcoming.filter((session) => String(session.date).slice(0, 10) <= weekEnd)
  const shown = thisWeek.length ? thisWeek : upcoming.slice(0, 1)

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Make-up sessions" meta={data && <span>{termLabel(data.term)}</span>} />

      {loading ? (
        <Skeleton className="h-20 w-full" />
      ) : (
        shown.length > 0 && (
          <StatGroup className="grid-cols-1">
            <StatCard
              label={
                thisWeek.length
                  ? `Your make-up sessions this week (${thisWeek.length})`
                  : 'Your next make-up session'
              }
              value={
                <ul className="space-y-1">
                  {shown.map((session) => (
                    <li key={session._id}>
                      <span className="font-mono">{session.offering?.course?.code}</span>{' '}
                      {groupLabel(session.slot)} · {formatDay(session.date, { year: false })} ·{' '}
                      <span className="font-mono">{sessionTime(session)}</span> · Room{' '}
                      <span className="font-mono">{session.room}</span>
                    </li>
                  ))}
                </ul>
              }
            />
          </StatGroup>
        )
      )}

      <DataTable
        columns={columns}
        data={sessions}
        loading={loading}
        searchPlaceholder="Search by course or room"
        filters={[{ column: 'status', label: 'Status', options: STATUS_FILTER_OPTIONS }]}
        emptyState={{
          title: 'No make-up sessions',
          description:
            'When the Coordinator books a make-up or extra session for one of your groups, it appears here and you get a notification.',
        }}
      />
    </div>
  )
}
