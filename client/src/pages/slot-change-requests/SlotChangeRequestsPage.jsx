import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import DataTable from '@/components/DataTable'
import EmptyState from '@/components/EmptyState'
import PageHeader from '@/components/PageHeader'
import StatusBadge from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useAuth } from '@/context/auth-context'
import {
  DAY_LABELS,
  formatTimeRange,
  ROLES,
  SLOT_CHANGE_STATUS_LABELS as STATUS_LABELS,
  SLOT_TYPE_LABELS,
} from '@/constants'
import api, { getErrorMessage } from '@/lib/api'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'

const formatDate = (value) =>
  value
    ? new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(
        new Date(value),
      )
    : '—'

function slotLabel(slot) {
  if (!slot) return '—'
  const meetings = (slot.meetings ?? [])
    .map(
      (meeting) =>
        `${DAY_LABELS[meeting.day] ?? meeting.day} ${formatTimeRange(meeting.startTime, meeting.endTime)}`,
    )
    .join(' + ')
  return `${SLOT_TYPE_LABELS[slot.slotType] ?? slot.slotType} ${slot.groupNumber} · ${meetings || 'No meeting time'}`
}

export default function SlotChangeRequestsPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [requests, setRequests] = useState([])
  const [loading, setLoading] = useState(true)
  const [selectedId, setSelectedId] = useState(null)
  const panelRef = useRef(null)
  const [submittedFrom, setSubmittedFrom] = useState('')
  const [submittedTo, setSubmittedTo] = useState('')

  const visibleRequests = useMemo(() => {
    if (!submittedFrom && !submittedTo) return requests
    // Use the same local calendar days as the Submitted column.
    const from = submittedFrom ? new Date(`${submittedFrom}T00:00:00`).getTime() : -Infinity
    const to = submittedTo ? new Date(`${submittedTo}T23:59:59.999`).getTime() : Infinity
    return requests.filter(({ submittedAt }) => {
      const submitted = submittedAt ? new Date(submittedAt).getTime() : NaN
      return submitted >= from && submitted <= to
    })
  }, [requests, submittedFrom, submittedTo])
  const selected = visibleRequests.find((request) => request._id === selectedId)

  const loadRequests = useCallback(async () => {
    setLoading(true)
    try {
      const { data } = await api.get('/slot-change-requests')
      setRequests(data)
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
    // Initial request synchronizes the page with the API.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadRequests()
  }, [loadRequests])

  const advisorOptions = useMemo(() => {
    const values = new Map()
    for (const request of requests) {
      if (request.advisor?._id) values.set(request.advisor._id, request.advisor.fullName)
    }
    return [...values].map(([value, label]) => ({ value, label }))
  }, [requests])

  const courseOptions = useMemo(() => {
    const codes = new Set(requests.map((request) => request.course?.code).filter(Boolean))
    return [...codes].sort().map((code) => ({ value: code, label: code }))
  }, [requests])

  const columns = useMemo(
    () => [
      {
        accessorKey: 'student.studentId',
        id: 'studentId',
        header: 'Student ID',
        accessorFn: (request) => request.student?.studentId ?? '',
        cell: ({ getValue }) => <span className="font-mono">{getValue()}</span>,
      },
      {
        id: 'student',
        accessorFn: (request) => request.student?.fullName ?? '',
        header: 'Student',
        cell: ({ row }) => (
          <div className="flex min-w-44 flex-col">
            <span className="font-medium">{row.original.student?.fullName}</span>
            <span className="text-xs text-muted-foreground">{row.original.student?.email}</span>
          </div>
        ),
      },
      { id: 'course', accessorFn: (request) => request.course?.code ?? '', header: 'Course' },
      {
        accessorKey: 'status',
        header: 'Status',
        cell: ({ getValue }) => (
          <StatusBadge status={getValue()} label={STATUS_LABELS[getValue()]} />
        ),
      },
      {
        id: 'advisor',
        accessorFn: (request) => request.advisor?._id ?? 'unassigned',
        header: 'Advisor',
        cell: ({ row }) => row.original.advisor?.fullName ?? 'Unassigned',
      },
      {
        accessorKey: 'submittedAt',
        header: 'Submitted',
        cell: ({ getValue }) => formatDate(getValue()),
      },
    ],
    [],
  )

  const filters = [
    {
      column: 'status',
      label: 'Status',
      options: Object.entries(STATUS_LABELS).map(([value, label]) => ({ value, label })),
    },
    { column: 'advisor', label: 'Advisor', options: advisorOptions },
    { column: 'course', label: 'Course', options: courseOptions },
  ]

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title="Slot-change requests"
        meta={`${requests.length} visible requests${user?.role === ROLES.ADVISOR ? ' from assigned students' : ''}`}
        actions={
          <Button variant="outline" onClick={loadRequests} disabled={loading}>
            Refresh
          </Button>
        }
      />
      <div className="flex flex-wrap items-end gap-3">
        <label className="space-y-1 text-sm">
          <span>Submitted from</span>
          <Input
            type="date"
            value={submittedFrom}
            max={submittedTo || undefined}
            onChange={(event) => setSubmittedFrom(event.target.value)}
          />
        </label>
        <label className="space-y-1 text-sm">
          <span>Submitted to</span>
          <Input
            type="date"
            value={submittedTo}
            min={submittedFrom || undefined}
            onChange={(event) => setSubmittedTo(event.target.value)}
          />
        </label>
        {(submittedFrom || submittedTo) && (
          <Button
            variant="ghost"
            onClick={() => {
              setSubmittedFrom('')
              setSubmittedTo('')
            }}
          >
            Clear dates
          </Button>
        )}
      </div>
      <DataTable
        columns={columns}
        data={visibleRequests}
        loading={loading}
        filters={filters}
        hiddenColumns={['studentId']}
        searchPlaceholder="Search by student ID, name or course code"
        onRowClick={(request) => setSelectedId(request._id)}
        selectedRowId={selectedId}
        initialSorting={[{ id: 'submittedAt', desc: true }]}
        emptyState={{
          title: requests.length ? 'No matching slot-change requests' : 'No slot-change requests',
          description: requests.length
            ? 'Try changing the date range or clearing the filters.'
            : 'Requests submitted by advising students will appear here.',
        }}
      />
      {selected ? (
        <section
          ref={panelRef}
          className="scroll-mt-6 rounded-xl border bg-card p-5"
          aria-label="Selected slot-change request details"
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="text-xs text-muted-foreground">Selected request</p>
              <h2 className="font-display text-2xl font-semibold">
                {selected.course?.code} · {selected.student?.studentId}
              </h2>
            </div>
            <div className="flex items-center gap-3">
              <StatusBadge status={selected.status} label={STATUS_LABELS[selected.status]} />
              <Button onClick={() => navigate(`/slot-change-requests/${selected._id}`)}>
                Review request
              </Button>
            </div>
          </div>
          <div className="mt-5 grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <Detail label="Student" value={selected.student?.fullName} />
            <Detail label="Advisor" value={selected.advisor?.fullName ?? 'Unassigned'} />
            <Detail
              label="Current slot"
              value={
                [selected.currentSlot, selected.pairedCurrentSlot]
                  .filter(Boolean)
                  .map(slotLabel)
                  .join(' / ') || slotLabel(null)
              }
            />
            <Detail
              label="Replacement slot"
              value={
                [selected.replacementSlot, selected.pairedReplacementSlot]
                  .filter(Boolean)
                  .map(slotLabel)
                  .join(' / ') || slotLabel(null)
              }
            />
            <Detail label="Submitted" value={formatDate(selected.submittedAt)} />
            <Detail label="Preference note" value={selected.preferenceNote || 'None'} />
            <Detail label="Response" value={selected.responseNote || 'No response yet'} />
          </div>
        </section>
      ) : (
        <EmptyState
          title="Select a request"
          description="Choose a row to inspect its current slot, advisor and response details."
        />
      )}
    </div>
  )
}

function Detail({ label, value }) {
  return (
    <div>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-1">{value}</div>
    </div>
  )
}
