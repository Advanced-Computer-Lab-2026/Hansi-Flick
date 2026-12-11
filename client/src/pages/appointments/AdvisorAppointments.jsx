import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { CalendarClock } from 'lucide-react'
import { toast } from 'sonner'
import DataTable from '@/components/DataTable'
import EmptyState from '@/components/EmptyState'
import PageHeader from '@/components/PageHeader'
import StatCard, { StatGroup } from '@/components/StatCard'
import StatusBadge from '@/components/StatusBadge'
import StudentId from '@/components/StudentId'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import {
  APPOINTMENT_STATUS,
  APPOINTMENT_STATUS_LABELS,
  APPOINTMENT_TOPICS,
  DAY_LABELS,
  formatTimeRange,
} from '@/constants'
import api, { getErrorMessage } from '@/lib/api'
import AppointmentDetails from './AppointmentDetails'
import MeetingTimesSheet from './MeetingTimesSheet'
import {
  cairoNow,
  formatDay,
  isUpcoming,
  sortAppointments,
  statusBadgeProps,
  topicLabel,
} from './appointment-format'

// Owner: Goda (Sprint 3, feature 3). The Advisor's appointments with their advising
// students: weekly meeting times, upcoming meetings, notes and action items, and each
// student's meeting history (search by name or ID).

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
  {
    id: 'student',
    accessorFn: (a) => `${a.student?.fullName ?? ''} ${a.student?.studentId ?? ''}`,
    header: 'Student',
    cell: ({ row }) => (
      <div className="flex flex-col">
        <span>{row.original.student?.fullName}</span>
        <StudentId studentId={row.original.student?.studentId} />
      </div>
    ),
  },
  {
    id: 'topic',
    accessorFn: (a) => a.topic,
    header: 'Topic',
    cell: ({ getValue }) => topicLabel(getValue()),
  },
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

export default function AdvisorAppointments() {
  const [appointments, setAppointments] = useState([])
  const [availability, setAvailability] = useState(null)
  const [loading, setLoading] = useState(true)
  const [timesOpen, setTimesOpen] = useState(false)
  // ?appointment=<id> opens that meeting's page; Back returns to the list.
  const [searchParams, setSearchParams] = useSearchParams()
  const selectedId = searchParams.get('appointment')
  const setSelectedId = (id) => setSearchParams(id ? { appointment: id } : {})

  useEffect(() => {
    let active = true
    Promise.all([api.get('/appointments'), api.get('/appointments/availability')])
      .then(([list, times]) => {
        if (!active) return
        setAppointments(list.data)
        setAvailability(times.data)
      })
      .catch(
        (error) => active && toast.error(getErrorMessage(error, 'Could not load appointments')),
      )
      .finally(() => active && setLoading(false))
    return () => {
      active = false
    }
  }, [])

  const now = cairoNow()
  const sorted = sortAppointments(appointments, now)
  const upcoming = appointments.filter((a) => isUpcoming(a, now))
  // Every meeting held today, including ones that have already started or finished.
  const today = appointments.filter(
    (a) => a.status !== APPOINTMENT_STATUS.CANCELLED && String(a.date).slice(0, 10) === now.date,
  )
  const awaitingNotes = appointments.filter(
    (a) =>
      a.status === APPOINTMENT_STATUS.BOOKED &&
      String(a.date).slice(0, 10) <= now.date &&
      !isUpcoming(a, now),
  )
  const openItems = appointments.reduce(
    (sum, a) => sum + (a.actionItems ?? []).filter((i) => !i.done).length,
    0,
  )
  const selected = appointments.find((a) => a._id === selectedId) ?? null
  const days = availability ? [...new Set(availability.windows.map((w) => w.day))] : []

  if (selected) {
    return (
      <AppointmentDetails
        appointment={selected}
        isAdvisor
        onBack={() => setSelectedId(null)}
        onChange={(updated) =>
          setAppointments((list) => list.map((a) => (a._id === updated._id ? updated : a)))
        }
      />
    )
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Advising appointments"
        meta={
          availability && (
            <>
              <span>Office {availability.office}</span>
              <span>{availability.appointmentLength}-minute meetings</span>
              <span>{days.map((d) => DAY_LABELS[d]).join(', ')}</span>
            </>
          )
        }
        actions={
          !loading && (
            <Button
              variant={availability ? 'outline' : 'default'}
              onClick={() => setTimesOpen(true)}
            >
              {availability ? 'Edit meeting times' : 'Set meeting times'}
            </Button>
          )
        }
      />

      {loading ? (
        <Skeleton className="h-20 w-full" />
      ) : !availability ? (
        <EmptyState
          icon={CalendarClock}
          title="Set your meeting times"
          description="Your advising students can book appointments once you choose your weekly meeting windows and office."
          action={<Button onClick={() => setTimesOpen(true)}>Set meeting times</Button>}
        />
      ) : (
        <StatGroup>
          <StatCard label="Today" value={today.length} />
          <StatCard label="Upcoming" value={upcoming.length} />
          <StatCard
            label="Waiting to be marked done"
            value={awaitingNotes.length}
            tone={awaitingNotes.length ? 'warning' : 'default'}
          />
          <StatCard label="Open action items (students)" value={openItems} />
        </StatGroup>
      )}

      <DataTable
        columns={columns}
        data={sorted}
        loading={loading}
        searchPlaceholder="Search by student name or ID"
        filters={[
          {
            column: 'status',
            label: 'Status',
            options: Object.values(APPOINTMENT_STATUS).map((value) => ({
              value,
              label: APPOINTMENT_STATUS_LABELS[value],
            })),
          },
          {
            column: 'topic',
            label: 'Topic',
            options: Object.values(APPOINTMENT_TOPICS).map((value) => ({
              value,
              label: topicLabel(value),
            })),
          },
        ]}
        onRowClick={(a) => setSelectedId(a._id)}
        selectedRowId={selectedId ?? undefined}
        emptyState={{
          title: 'No appointments yet',
          description: 'Your advising students see your meeting times and book them here.',
        }}
      />

      <MeetingTimesSheet
        open={timesOpen}
        onOpenChange={setTimesOpen}
        availability={availability}
        onSaved={setAvailability}
      />
    </div>
  )
}
