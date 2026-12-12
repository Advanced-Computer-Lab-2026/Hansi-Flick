import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { toast } from 'sonner'
import DataTable from '@/components/DataTable'
import PageHeader from '@/components/PageHeader'
import StatCard, { StatGroup } from '@/components/StatCard'
import StatusBadge from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import {
  APPOINTMENT_STATUS,
  APPOINTMENT_STATUS_LABELS,
  APPOINTMENT_TOPICS,
  formatTimeRange,
} from '@/constants'
import api, { getErrorMessage } from '@/lib/api'
import AppointmentDetails from './AppointmentDetails'
import BookAppointmentSheet from './BookAppointmentSheet'
import {
  cairoNow,
  formatDay,
  formatSlot,
  isUpcoming,
  sortAppointments,
  statusBadgeProps,
  topicLabel,
} from './appointment-format'

// Owner: Goda (Sprint 3, feature 3). The advising student's appointments with their
// own Advisor: book a meeting, see upcoming and past ones, and tick the
// action items off.

const columns = [
  {
    id: 'date',
    accessorFn: (a) => `${String(a.date).slice(0, 10)} ${a.startTime}`,
    header: 'Date',
    cell: ({ row }) => formatDay(row.original.date),
  },
  {
    id: 'time',
    accessorFn: (a) => formatTimeRange(a.startTime, a.endTime),
    header: 'Time',
    cell: ({ getValue }) => <span className="font-mono">{getValue()}</span>,
  },
  { id: 'topic', accessorFn: (a) => topicLabel(a.topic), header: 'Topic' },
  {
    id: 'actionItems',
    accessorFn: (a) =>
      a.actionItems?.length
        ? `${a.actionItems.filter((i) => i.done).length} of ${a.actionItems.length} done`
        : '',
    header: 'Action items',
  },
  {
    accessorKey: 'status',
    header: 'Status',
    cell: ({ getValue }) => <StatusBadge {...statusBadgeProps(getValue())} />,
  },
  {
    // Shows that a row opens; the click itself reaches the row's onRowClick.
    id: 'open',
    header: () => <span className="sr-only">Open</span>,
    cell: () => (
      <Button variant="outline" size="sm" tabIndex={-1}>
        Open
      </Button>
    ),
    enableSorting: false,
  },
]

export default function StudentAppointments() {
  const [appointments, setAppointments] = useState([])
  const [times, setTimes] = useState(null)
  const [loading, setLoading] = useState(true)
  const [timesError, setTimesError] = useState('')
  const [bookOpen, setBookOpen] = useState(false)
  const [reload, setReload] = useState(0)
  // ?book=<topic> (e.g. from the recovery plan) opens booking with that topic chosen.
  const [search, setSearch] = useSearchParams()
  // ?appointment=<id> opens that meeting's page; Back returns to the list.
  const selectedId = search.get('appointment')
  const setSelectedId = (id) => setSearch(id ? { appointment: id } : {})
  const requestedTopic = search.get('book')

  useEffect(() => {
    let active = true
    Promise.all([
      api.get('/appointments'),
      api.get('/appointments/times').catch((error) => ({ error })),
    ])
      .then(([list, timesResult]) => {
        if (!active) return
        setAppointments(list.data)
        if (timesResult.error) {
          setTimes(null)
          setTimesError(getErrorMessage(timesResult.error, 'Could not load meeting times'))
        } else {
          setTimes(timesResult.data)
          setTimesError('')
        }
      })
      .catch(
        (error) => active && toast.error(getErrorMessage(error, 'Could not load appointments')),
      )
      .finally(() => active && setLoading(false))
    return () => {
      active = false
    }
  }, [reload])

  const now = cairoNow()
  const sorted = sortAppointments(appointments, now)
  const upcoming = sorted.find((a) => isUpcoming(a, now))
  const openItems = appointments.reduce(
    (sum, a) => sum + (a.actionItems ?? []).filter((i) => !i.done).length,
    0,
  )
  const selected = appointments.find((a) => a._id === selectedId) ?? null

  // Why booking isn't possible right now, shown under the button.
  const blockReason = timesError
    ? timesError
    : times && !times.availability
      ? "Your advisor hasn't set meeting times yet"
      : upcoming
        ? `You already have an appointment on ${formatSlot(upcoming)}. Cancel it to book another`
        : null

  // Booking opened from a link with a topic (and only when booking is possible; the
  // reason it isn't is shown under the button).
  const presetTopic = Object.values(APPOINTMENT_TOPICS).includes(requestedTopic)
    ? requestedTopic
    : ''
  const autoOpen = Boolean(presetTopic) && !loading && !blockReason

  const replace = (updated) => {
    setAppointments((list) => list.map((a) => (a._id === updated._id ? updated : a)))
    // A cancelled time is free again: refresh the times.
    if (updated.status === APPOINTMENT_STATUS.CANCELLED) setReload((n) => n + 1)
  }

  if (selected) {
    return (
      <AppointmentDetails
        appointment={selected}
        isAdvisor={false}
        onBack={() => setSelectedId(null)}
        onChange={replace}
      />
    )
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Advising appointments"
        meta={
          times?.advisor && (
            <>
              <span>Advisor: {times.advisor.fullName}</span>
              {times.availability && <span>Office {times.availability.office}</span>}
            </>
          )
        }
        actions={
          <Button onClick={() => setBookOpen(true)} disabled={loading || Boolean(blockReason)}>
            Book appointment
          </Button>
        }
      />
      {!loading && blockReason && (
        <p className="-mt-3 text-sm text-muted-foreground">{blockReason}</p>
      )}

      {loading ? (
        <Skeleton className="h-20 w-full" />
      ) : (
        <StatGroup>
          <StatCard
            label="Next appointment"
            value={upcoming ? formatSlot(upcoming) : 'None booked'}
          />
          <StatCard
            label="Meetings held"
            value={appointments.filter((a) => a.status === APPOINTMENT_STATUS.COMPLETED).length}
          />
          <StatCard
            label="Open action items"
            value={openItems}
            tone={openItems ? 'warning' : 'default'}
          />
        </StatGroup>
      )}

      <DataTable
        columns={columns}
        data={sorted}
        loading={loading}
        searchable={false}
        filters={[
          {
            column: 'status',
            label: 'Status',
            options: Object.values(APPOINTMENT_STATUS).map((value) => ({
              value,
              label: APPOINTMENT_STATUS_LABELS[value],
            })),
          },
        ]}
        onRowClick={(a) => setSelectedId(a._id)}
        selectedRowId={selectedId ?? undefined}
        emptyState={{
          title: 'No appointments yet',
          description: 'Book a meeting with your advisor to talk about your schedule or progress.',
        }}
      />

      <BookAppointmentSheet
        key={autoOpen ? presetTopic : 'any'}
        open={bookOpen || autoOpen}
        onOpenChange={(next) => {
          setBookOpen(next)
          if (!next && requestedTopic) setSearch({}, { replace: true })
        }}
        data={times}
        topic={autoOpen ? presetTopic : ''}
        onBooked={(appointment) => {
          setAppointments((list) => [appointment, ...list])
          setReload((n) => n + 1)
        }}
      />
    </div>
  )
}
