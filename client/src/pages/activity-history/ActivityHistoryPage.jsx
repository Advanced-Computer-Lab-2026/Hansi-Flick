import { useCallback, useEffect, useMemo, useState } from 'react'
import DataTable from '@/components/DataTable'
import EmptyState from '@/components/EmptyState'
import PageHeader from '@/components/PageHeader'
import StatusBadge from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import api, { getErrorMessage } from '@/lib/api'
import { toast } from 'sonner'

const ACTION_LABELS = { processed: 'Processed', reopened: 'Reopened' }
const formatDate = (value) =>
  value
    ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(
        new Date(value),
      )
    : '—'

export default function ActivityHistoryPage() {
  const [records, setRecords] = useState([])
  const [loading, setLoading] = useState(true)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [search, setSearch] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const params = {}
      if (from) params.from = from
      if (to) params.to = to
      if (search) params.search = search
      const { data } = await api.get('/activity-history', { params })
      setRecords(data)
    } catch (error) {
      toast.error(getErrorMessage(error))
    } finally {
      setLoading(false)
    }
  }, [from, search, to])

  useEffect(() => {
    // Filter changes reload the displayed history.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load()
  }, [load])

  const columns = useMemo(
    () => [
      {
        accessorKey: 'student.studentId',
        id: 'studentId',
        accessorFn: (row) => row.student?.studentId ?? '',
        header: 'Student ID',
        cell: ({ getValue }) => <span className="font-mono">{getValue()}</span>,
      },
      {
        id: 'student',
        accessorFn: (row) => row.student?.fullName ?? '',
        header: 'Student',
        cell: ({ row }) => (
          <div>
            <div className="font-medium">{row.original.student?.fullName}</div>
            <div className="text-xs text-muted-foreground">{row.original.student?.email}</div>
          </div>
        ),
      },
      {
        accessorKey: 'action',
        header: 'Action',
        cell: ({ getValue }) => (
          <StatusBadge status={getValue()} label={ACTION_LABELS[getValue()]} />
        ),
      },
      { accessorKey: 'scheduleVersion', header: 'Schedule version' },
      {
        id: 'staff',
        accessorFn: (row) => row.staff?.fullName ?? '',
        header: 'Staff member',
        cell: ({ row }) => (
          <div>
            <div>{row.original.staff?.fullName}</div>
            <div className="text-xs text-muted-foreground">
              {row.original.staff?.email} · {row.original.staff?.role}
            </div>
          </div>
        ),
      },
      {
        accessorKey: 'occurredAt',
        header: 'Date and time',
        cell: ({ getValue }) => formatDate(getValue()),
      },
      {
        accessorKey: 'reopeningReason',
        header: 'Reopening reason',
        cell: ({ getValue }) => getValue() || '—',
      },
    ],
    [],
  )

  const exportHistory = () => {
    const params = new URLSearchParams()
    if (from) params.set('from', from)
    if (to) params.set('to', to)
    if (search) params.set('search', search)
    window.open(
      `/api/activity-history/export?${params.toString()}`,
      '_blank',
      'noopener,noreferrer',
    )
  }

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title="Schedule activity history"
        meta={`${records.length} recorded actions`}
        action={
          <div className="flex gap-2">
            <Button variant="outline" onClick={load}>
              Refresh
            </Button>
            <Button onClick={exportHistory}>Export CSV</Button>
          </div>
        }
      />
      <div className="grid gap-3 rounded-xl border bg-card p-4 sm:grid-cols-3">
        <label className="text-sm">
          From
          <input
            type="date"
            value={from}
            onChange={(event) => setFrom(event.target.value)}
            className="mt-1 block w-full rounded-md border bg-background px-3 py-2"
          />
        </label>
        <label className="text-sm">
          To
          <input
            type="date"
            value={to}
            onChange={(event) => setTo(event.target.value)}
            className="mt-1 block w-full rounded-md border bg-background px-3 py-2"
          />
        </label>
        <label className="text-sm">
          Student or staff search
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="ID, name or GUC email"
            className="mt-1 block w-full rounded-md border bg-background px-3 py-2"
          />
        </label>
      </div>
      {!loading && records.length === 0 ? (
        <EmptyState
          title="No schedule activity"
          description="Processing and reopening actions will appear here automatically."
        />
      ) : (
        <DataTable
          columns={columns}
          data={records}
          loading={loading}
          filters={[
            {
              column: 'action',
              label: 'Action',
              options: Object.entries(ACTION_LABELS).map(([value, label]) => ({ value, label })),
            },
          ]}
          searchPlaceholder="Search displayed activity"
          emptyState={{
            title: 'No matching activity',
            description: 'Try clearing the search or date filters.',
          }}
        />
      )}
    </div>
  )
}
