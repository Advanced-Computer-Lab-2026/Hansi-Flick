import { useCallback, useEffect, useRef, useState } from 'react'
import { Search } from 'lucide-react'
import { toast } from 'sonner'
import DataTable from '@/components/DataTable'
import EmptyState from '@/components/EmptyState'
import PageHeader from '@/components/PageHeader'
import StatusBadge from '@/components/StatusBadge'
import StudentId from '@/components/StudentId'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { REQUEST_DECISION, REQUEST_DECISION_LABELS } from '@/constants'
import api, { getErrorMessage } from '@/lib/api'

// Owner: Mohy (req 65). Every mandatory-course removal request, newest first. Reqs 66
// and 67 add search and filters through the same endpoint's query parameters.
const LIST_URL = '/students/mandatory-removal-requests/list'
// Req 66 (Mohy): wait this long after typing stops; the server refuses longer input.
const SEARCH_DEBOUNCE_MS = 300
const SEARCH_MAX_LENGTH = 100
// End Req 66 (Mohy)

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
  // Req 66 (Mohy): `search` is what's typed; `query` is sent after the debounce.
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const latest = useRef(null)
  // End Req 66 (Mohy)

  const load = useCallback(async ({ announce = false, search: text = '' } = {}) => {
    // Req 66 (Mohy): a newer search cancels the older request, so results never go stale.
    latest.current?.abort()
    const controller = new AbortController()
    latest.current = controller
    // End Req 66 (Mohy)
    setLoading(true)
    setError('')
    try {
      const { data } = await api.get(LIST_URL, {
        params: text ? { search: text } : {},
        signal: controller.signal,
      })
      setRequests(data.requests)
      if (announce) toast.success('Removal requests refreshed')
    } catch (err) {
      if (controller.signal.aborted) return
      const message = getErrorMessage(err, 'Could not load removal requests')
      setError(message)
      toast.error(message)
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }, [])

  // Req 66 (Mohy)
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [search])
  // End Req 66 (Mohy)

  useEffect(() => {
    // Loads on open and again for each debounced search.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load({ search: query })
    return () => latest.current?.abort()
  }, [load, query])

  const noMatches = !loading && !error && query && requests.length === 0

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title="Mandatory-course removals"
        breadcrumbs={[{ label: 'Requests', to: '/requests' }]}
        meta={<span>Newest first</span>}
        actions={
          <Button
            variant="outline"
            disabled={loading}
            onClick={() => load({ announce: true, search: query })}
          >
            Refresh
          </Button>
        }
      />
      {/* Req 66 (Mohy) */}
      <div className="relative w-full sm:w-96">
        <Search
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          type="search"
          value={search}
          maxLength={SEARCH_MAX_LENGTH}
          onChange={(event) => setSearch(event.target.value)}
          placeholder="Search by student ID, course code, or Advisor name or email"
          aria-label="Search by student ID, course code, or Advisor name or email"
          className="pl-9"
        />
      </div>
      {/* End Req 66 (Mohy) */}
      {error ? (
        <div role="alert">
          <EmptyState
            title="Could not load removal requests"
            description={error}
            action={
              <Button variant="outline" onClick={() => load({ search: query })}>
                Try again
              </Button>
            }
          />
        </div>
      ) : noMatches ? (
        <EmptyState
          title="No matching requests"
          description={`Nothing matches "${query}". Try part of a student ID, a course code, or an Advisor's name or GUC email.`}
          action={
            <Button variant="outline" onClick={() => setSearch('')}>
              Clear search
            </Button>
          }
        />
      ) : (
        <DataTable
          columns={columns}
          data={requests}
          loading={loading}
          initialSorting={[{ id: 'createdAt', desc: true }]}
          searchPlaceholder="Filter these results"
          emptyState={{
            title: 'No removal requests',
            description: 'Requests Advisors submit to remove a mandatory course appear here.',
          }}
        />
      )}
    </div>
  )
}
