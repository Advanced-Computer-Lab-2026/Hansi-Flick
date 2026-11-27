import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import DataTable from '@/components/DataTable'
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

function csvCell(value) {
  const text = String(value ?? '')
  const safeText = /^[\s]*[=+@-]|^[\t\r\n]/.test(text) ? `'${text}` : text
  return `"${safeText.replaceAll('"', '""')}"`
}

function exportHistory(records) {
  const rows = [
    [
      'Student ID',
      'Action',
      'Schedule version',
      'Staff name',
      'Staff email',
      'Staff role',
      'Date',
      'Reopening reason',
    ],
    ...records.map((record) => [
      record.student?.studentId,
      ACTION_LABELS[record.action] ?? record.action,
      record.scheduleVersion,
      record.staff?.fullName,
      record.staff?.email,
      record.staff?.role,
      record.occurredAt,
      record.reopeningReason,
    ]),
  ]
  const csv = rows.map((row) => row.map(csvCell).join(',')).join('\r\n')
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'schedule-activity-history.csv'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export default function ActivityHistoryPage() {
  const [searchParams] = useSearchParams()
  const studentId = searchParams.get('studentId') ?? ''
  return <ActivityHistory key={studentId} studentId={studentId} />
}

function ActivityHistory({ studentId }) {
  const [records, setRecords] = useState([])
  const [loading, setLoading] = useState(true)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [search, setSearch] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const params = {}
      if (studentId) params.studentId = studentId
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
  }, [from, search, studentId, to])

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

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title={studentId ? 'Student activity history' : 'Schedule activity history'}
        breadcrumbs={
          studentId
            ? [
                { label: 'Activity history', to: '/activity-history' },
                {
                  label: records[0]?.student?.fullName ?? 'Student workspace',
                  to: `/students/${encodeURIComponent(studentId)}`,
                },
              ]
            : []
        }
        meta={`${records.length} recorded actions`}
        actions={
          <Button variant="outline" onClick={load} disabled={loading}>
            Refresh
          </Button>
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
        hiddenColumns={['studentId']}
        searchPlaceholder="Search displayed activity"
        toolbar={({ matchingRows, loading }) => (
          <Button
            onClick={() => exportHistory(matchingRows)}
            disabled={loading || matchingRows.length === 0}
          >
            Export CSV
          </Button>
        )}
        emptyState={{
          title: 'No matching activity',
          description:
            'Schedule processing and reopening actions appear here. Try clearing your filters.',
        }}
      />
    </div>
  )
}
