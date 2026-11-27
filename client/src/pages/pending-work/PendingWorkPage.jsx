import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import DataTable from '@/components/DataTable'
import EmptyState from '@/components/EmptyState'
import PageHeader from '@/components/PageHeader'
import StatCard, { StatGroup } from '@/components/StatCard'
import StatusBadge from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import {
  EXTRA_HOURS_DECISION_LABELS,
  REQUEST_DECISION_LABELS,
  SETTLEMENT_STATUS_LABELS,
  SLOT_CHANGE_STATUS_LABELS,
  SWAP_REQUEST_STATUS_LABELS,
  WORKFLOW_STATUS_LABELS,
} from '@/constants'
import api, { getErrorMessage } from '@/lib/api'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { toast } from 'sonner'

const TYPE_LABELS = { normal: 'Normal students', advising: 'Advising students' }
const REQUEST_TYPE_LABELS = {
  slotChange: 'Slot-change requests',
  groupSwap: 'Group-swap requests',
  mandatoryRemoval: 'Mandatory-removal requests',
  exitExam: 'Exit-exam requests',
  extraHours: 'Extra-hours requests',
  scheduleDraft: 'Advising schedule drafts',
  scheduleReview: 'Schedules awaiting review',
  scheduleProcess: 'Schedules awaiting processing',
}
const REQUEST_STATUS_LABELS = {
  ...REQUEST_DECISION_LABELS,
  ...EXTRA_HOURS_DECISION_LABELS,
  ...SLOT_CHANGE_STATUS_LABELS,
  ...SWAP_REQUEST_STATUS_LABELS,
  ...WORKFLOW_STATUS_LABELS,
  ...SETTLEMENT_STATUS_LABELS,
}
const requestTypes = (row) => [
  ...new Set([...row.pendingRequests, ...(row.completedSwaps ?? [])].map(({ type }) => type)),
]

const formatDate = (value) =>
  value
    ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(
        new Date(value),
      )
    : '—'

export default function PendingWorkPage() {
  const [payload, setPayload] = useState({ rows: [], grouped: {} })
  const [loading, setLoading] = useState(true)
  const [selectedId, setSelectedId] = useState(null)
  const panelRef = useRef(null)
  // The request counts start folded away, so the page opens calm.
  const [showRequests, setShowRequests] = useState(false)
  const rows = payload.rows
  const selected = rows.find((row) => row._id === selectedId)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const { data } = await api.get('/pending-work')
      setPayload(data)
    } catch (error) {
      toast.error(getErrorMessage(error))
    } finally {
      setLoading(false)
    }
  }, [])

  // Bring the opened details into view, so the click visibly does something.
  useEffect(() => {
    if (selectedId) panelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [selectedId])

  useEffect(() => {
    // Initial request synchronizes the dashboard with the API.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load()
  }, [load])

  const columns = useMemo(
    () => [
      {
        accessorKey: 'studentId',
        header: 'Student ID',
        cell: ({ getValue }) => <span className="font-mono">{getValue()}</span>,
      },
      {
        accessorKey: 'fullName',
        header: 'Student',
        cell: ({ row }) => (
          <div>
            <div className="font-medium">{row.original.fullName}</div>
            <div className="text-xs text-muted-foreground">{row.original.email}</div>
          </div>
        ),
      },
      {
        accessorKey: 'studentType',
        header: 'Student type',
        cell: ({ getValue }) => TYPE_LABELS[getValue()] ?? getValue(),
      },
      {
        accessorKey: 'workflowStatus',
        header: 'Workflow status',
        cell: ({ getValue }) => <StatusBadge status={getValue()} />,
      },
      {
        accessorKey: 'blockingStep',
        header: 'Blocking step',
        cell: ({ getValue }) => getValue() ?? 'None',
      },
      {
        accessorKey: 'pendingRequestCount',
        header: 'Requests awaiting action',
        filterFn: (row, columnId, value) =>
          (row.getValue(columnId) > 0 ? 'hasPending' : 'none') === value,
      },
      {
        id: 'requestType',
        header: 'Request types',
        accessorFn: requestTypes,
        enableSorting: false,
        cell: ({ getValue }) =>
          getValue()
            .map((type) => REQUEST_TYPE_LABELS[type] ?? type)
            .join(', ') || 'None',
      },
      {
        id: 'advisor',
        accessorFn: (row) => row.advisor?._id ?? 'unassigned',
        header: 'Advisor',
        cell: ({ row }) => row.original.advisor?.fullName ?? 'Unassigned',
      },
      {
        accessorKey: 'updatedAt',
        header: 'Last update',
        cell: ({ getValue }) => formatDate(getValue()),
      },
    ],
    [],
  )

  const filters = [
    {
      column: 'studentType',
      label: 'Student type',
      options: Object.entries(TYPE_LABELS).map(([value, label]) => ({ value, label })),
    },
    {
      column: 'workflowStatus',
      label: 'Workflow status',
      options: [...new Set(payload.rows.map((row) => row.workflowStatus))].map((value) => ({
        value,
        label: WORKFLOW_STATUS_LABELS[value] ?? value,
      })),
    },
    {
      column: 'pendingRequestCount',
      label: 'Requests',
      options: [
        { value: 'none', label: 'No pending requests' },
        { value: 'hasPending', label: 'At least one pending request' },
      ],
    },
    {
      column: 'requestType',
      label: 'Request type',
      options: Object.entries(REQUEST_TYPE_LABELS).map(([value, label]) => ({ value, label })),
    },
    {
      column: 'advisor',
      label: 'Advisor',
      options: [
        ...new Map(
          rows.map(({ advisor }) => [
            advisor?._id ?? 'unassigned',
            advisor?.fullName ?? 'Unassigned',
          ]),
        ),
      ]
        .sort(([, first], [, second]) => first.localeCompare(second))
        .map(([value, label]) => ({ value, label })),
    },
  ]
  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title="Requests"
        meta="Coordinator workflow dashboard"
        actions={
          <Button variant="outline" onClick={load}>
            Refresh
          </Button>
        }
      />
      <StatGroup className={showRequests ? undefined : 'sm:w-fit'}>
        <StatCard label={TYPE_LABELS.normal} value={payload.grouped.byStudentType?.normal ?? 0} />
        <StatCard
          label={TYPE_LABELS.advising}
          value={payload.grouped.byStudentType?.advising ?? 0}
        />
        {showRequests &&
          Object.entries(payload.grouped.byRequestType ?? {}).map(([type, count]) => (
            <StatCard
              key={type}
              label={REQUEST_TYPE_LABELS[type] ?? type}
              value={count}
              tone="warning"
            />
          ))}
        {!showRequests && (
          <div className="flex items-center justify-center px-4.5 py-3.5">
            <Button variant="outline" onClick={() => setShowRequests(true)} aria-expanded={false}>
              Show requests ({Object.keys(payload.grouped.byRequestType ?? {}).length})
              <ChevronDown aria-hidden="true" />
            </Button>
          </div>
        )}
      </StatGroup>
      {showRequests && (
        <div className="-mt-6 flex justify-end">
          <Button variant="ghost" size="sm" onClick={() => setShowRequests(false)} aria-expanded>
            Hide requests <ChevronUp aria-hidden="true" />
          </Button>
        </div>
      )}
      {!loading && rows.length === 0 ? (
        <EmptyState
          title="No pending work"
          description="All seeded students and requests are currently clear."
        />
      ) : (
        <DataTable
          columns={columns}
          data={rows}
          loading={loading}
          filters={filters}
          hiddenColumns={['studentId']}
          searchPlaceholder="Search by student ID, name or email"
          onRowClick={(row) => setSelectedId(row._id)}
          selectedRowId={selectedId}
          initialSorting={[{ id: 'pendingRequestCount', desc: true }]}
          emptyState={{
            title: 'No matching students',
            description: 'Try clearing the search or table filters.',
          }}
        />
      )}
      {selected && (
        <section ref={panelRef} className="scroll-mt-6 rounded-xl border bg-card p-5">
          <h2 className="font-display text-xl font-semibold">{selected.fullName}</h2>
          <div className="mt-2">
            <StatusBadge status={selected.workflowStatus} />
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {selected.blockingStep ?? 'No blocking step'} · {selected.pendingRequestCount}{' '}
            {selected.pendingRequestCount === 1 ? 'request' : 'requests'} awaiting action
          </p>
          {selected.completedSwaps?.length > 0 && (
            <p className="mt-2 text-sm text-muted-foreground">
              Completed group swaps: {selected.completedSwaps.length}
            </p>
          )}
          {selected.pendingRequests.length > 0 && (
            <ul className="mt-4 space-y-2 text-sm">
              {selected.pendingRequests.map((request) => (
                <li key={request._id} className="rounded-lg border p-3">
                  <span className="font-medium">
                    {REQUEST_TYPE_LABELS[request.type] ?? request.type}
                  </span>
                  {request.courseCode && <span> · {request.courseCode}</span>}
                  <span className="ml-2">
                    <StatusBadge
                      status={request.status}
                      label={REQUEST_STATUS_LABELS[request.status]}
                    />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  )
}
