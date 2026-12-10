import { useCallback, useEffect, useState } from 'react'
import { CalendarPlus } from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'
import DataTable from '@/components/DataTable'
import PageHeader from '@/components/PageHeader'
import StatCard, { StatGroup } from '@/components/StatCard'
import StatusBadge from '@/components/StatusBadge'
import FormDialog from '@/components/form/FormDialog'
import FormField from '@/components/form/FormField'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import api, { getErrorMessage } from '@/lib/api'
import PlanMakeUpSheet from './PlanMakeUpSheet'
import {
  STATUS_FILTER_OPTIONS,
  cairoNow,
  displayStatus,
  formatDay,
  groupLabel,
  sessionTime,
  sortSessions,
  termLabel,
} from './make-up-format'

// Owner: Layal (Sprint 3, feature 2). The Coordinator's make-up and extra sessions for
// the current term: plan a new one (free times for the whole group, then a free
// room), see every session, and cancel an upcoming one with a reason. Students are
// notified both times.

const cancelSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(1, 'Give a reason for cancelling')
    .max(500, 'Keep the reason under 500 characters'),
})

export default function CoordinatorMakeUps() {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [planOpen, setPlanOpen] = useState(false)
  const [cancelling, setCancelling] = useState(null)

  const load = useCallback(() => {
    return api
      .get('/make-up-sessions')
      .then(({ data: result }) => setData(result))
      .catch((error) => toast.error(getErrorMessage(error, 'Could not load make-up sessions')))
      .finally(() => setLoading(false))
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const now = cairoNow()
  const sessions = sortSessions(data?.sessions ?? [], now)
  const count = (key) => sessions.filter((s) => displayStatus(s, now).key === key).length
  const studentsReached = sessions
    .filter((s) => displayStatus(s, now).key === 'upcoming')
    .reduce((sum, s) => sum + (s.slot?.assignedCount ?? 0), 0)

  const columns = [
    {
      accessorKey: 'reference',
      header: 'Reference',
      cell: ({ getValue }) => <span className="font-mono">{getValue()}</span>,
    },
    {
      id: 'group',
      accessorFn: (s) => `${s.offering?.course?.code ?? ''} ${groupLabel(s.slot)}`,
      header: 'Group',
      cell: ({ row }) => (
        <div className="flex flex-col">
          <span className="font-mono">{row.original.offering?.course?.code}</span>
          <span className="text-xs text-muted-foreground">
            {groupLabel(row.original.slot)} · {row.original.slot?.assignedCount ?? 0} students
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
    {
      id: 'actions',
      header: '',
      enableSorting: false,
      cell: ({ row }) => {
        const status = displayStatus(row.original).key
        if (status === 'cancelled') return null
        if (status === 'held') {
          return <span className="text-xs text-muted-foreground">Already held</span>
        }
        return (
          <Button size="sm" variant="outline" onClick={() => setCancelling(row.original)}>
            Cancel
          </Button>
        )
      },
    },
  ]

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Make-up sessions"
        meta={data && <span>{termLabel(data.term)}</span>}
        actions={
          <Button onClick={() => setPlanOpen(true)}>
            <CalendarPlus data-icon="inline-start" aria-hidden="true" />
            Plan a session
          </Button>
        }
      />

      {loading ? (
        <Skeleton className="h-20 w-full" />
      ) : (
        <StatGroup>
          <StatCard label="Upcoming" value={count('upcoming')} />
          <StatCard label="Students in upcoming sessions" value={studentsReached} />
          <StatCard label="Held" value={count('held')} />
          <StatCard label="Cancelled" value={count('cancelled')} />
        </StatGroup>
      )}

      <DataTable
        columns={columns}
        data={sessions}
        loading={loading}
        searchPlaceholder="Search by reference, course or room"
        filters={[{ column: 'status', label: 'Status', options: STATUS_FILTER_OPTIONS }]}
        emptyState={{
          title: 'No make-up sessions yet',
          description:
            'Plan one to find a time when the whole group is free and a room that is empty then.',
          action: <Button onClick={() => setPlanOpen(true)}>Plan a session</Button>,
        }}
      />

      <PlanMakeUpSheet open={planOpen} onOpenChange={setPlanOpen} onBooked={load} />

      <FormDialog
        open={Boolean(cancelling)}
        onOpenChange={(open) => !open && setCancelling(null)}
        title={cancelling ? `Cancel ${cancelling.reference}?` : 'Cancel session'}
        description={
          cancelling &&
          `${cancelling.offering?.course?.code} ${groupLabel(cancelling.slot)} on ${formatDay(cancelling.date)}, ${sessionTime(cancelling)} in ${cancelling.room}. Every student in the group is notified with your reason, and the room and time become free again.`
        }
        schema={cancelSchema}
        defaultValues={{ reason: '' }}
        submitLabel="Cancel session"
        successMessage="Make-up session cancelled"
        onSubmit={async (values) => {
          await api.post(`/make-up-sessions/${cancelling._id}/cancel`, values)
          await load()
        }}
      >
        {(form) => (
          <FormField form={form} name="reason" label="Reason">
            {(field) => <Textarea rows={3} {...field} />}
          </FormField>
        )}
      </FormDialog>
    </div>
  )
}
