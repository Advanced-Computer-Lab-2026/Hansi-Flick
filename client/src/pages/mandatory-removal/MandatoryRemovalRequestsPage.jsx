import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import DataTable from '@/components/DataTable'
import EmptyState from '@/components/EmptyState'
import PageHeader from '@/components/PageHeader'
import StatusBadge from '@/components/StatusBadge'
import StudentId from '@/components/StudentId'
import { Button } from '@/components/ui/button'
import { REQUEST_DECISION, REQUEST_DECISION_LABELS } from '@/constants'
import api, { getErrorMessage } from '@/lib/api'

// Owner: Mohy (req 65). Every mandatory-course removal request, newest first. Reqs 66
// and 67 add search and filters through the same endpoint's query parameters.
const LIST_URL = '/students/mandatory-removal-requests/list'

const DECISION_TONES = {
  [REQUEST_DECISION.PENDING]: 'warning',
  [REQUEST_DECISION.APPROVED]: 'success',
  [REQUEST_DECISION.REJECTED]: 'danger',
}

const formatDate = (value) =>
  value
    ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(
        new Date(value),
      )
    : '—'

const columns = [
  {
    id: 'student',
    header: 'Student',
    accessorFn: (row) => `${row.student?.fullName ?? ''} ${row.student?.studentId ?? ''}`,
    cell: ({ row }) => (
      <div className="flex flex-col gap-0.5">
        <span>{row.original.student?.fullName ?? '—'}</span>
        <StudentId studentId={row.original.student?.studentId} />
      </div>
    ),
  },
  {
    id: 'course',
    header: 'Course',
    accessorFn: (row) => `${row.course?.code ?? ''} ${row.course?.name ?? ''}`,
    cell: ({ row }) => (
      <div className="flex flex-col gap-0.5">
        <span className="font-mono">{row.original.course?.code ?? '—'}</span>
        <span className="text-sm text-muted-foreground">{row.original.course?.name}</span>
      </div>
    ),
  },
  {
    id: 'advisor',
    header: 'Advisor',
    accessorFn: (row) => row.advisor?.fullName ?? '',
    cell: ({ row }) => row.original.advisor?.fullName ?? '—',
  },
  { accessorKey: 'reasonLabel', header: 'Reason' },
  {
    accessorKey: 'status',
    header: 'Status',
    cell: ({ getValue }) => (
      <StatusBadge
        label={REQUEST_DECISION_LABELS[getValue()] ?? getValue()}
        tone={DECISION_TONES[getValue()]}
      />
    ),
  },
  {
    accessorKey: 'createdAt',
    header: 'Submitted',
    cell: ({ getValue }) => formatDate(getValue()),
  },
]

export default function MandatoryRemovalRequestsPage() {
  const [requests, setRequests] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async ({ announce = false } = {}) => {
    setLoading(true)
    setError('')
    try {
      const { data } = await api.get(LIST_URL)
      setRequests(data.requests)
      if (announce) toast.success('Removal requests refreshed')
    } catch (err) {
      const message = getErrorMessage(err, 'Could not load removal requests')
      setError(message)
      toast.error(message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    // Initial request synchronizes the page with the API.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load()
  }, [load])

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title="Mandatory-course removals"
        breadcrumbs={[{ label: 'Requests', to: '/requests' }]}
        meta={<span>Newest first</span>}
        actions={
          <Button variant="outline" disabled={loading} onClick={() => load({ announce: true })}>
            Refresh
          </Button>
        }
      />
      {error ? (
        <div role="alert">
          <EmptyState
            title="Could not load removal requests"
            description={error}
            action={
              <Button variant="outline" onClick={() => load()}>
                Try again
              </Button>
            }
          />
        </div>
      ) : (
        <DataTable
          columns={columns}
          data={requests}
          loading={loading}
          initialSorting={[{ id: 'createdAt', desc: true }]}
          searchPlaceholder="Search students, courses or Advisors"
          emptyState={{
            title: 'No removal requests',
            description: 'Requests Advisors submit to remove a mandatory course appear here.',
          }}
        />
      )}
    </div>
  )
}
