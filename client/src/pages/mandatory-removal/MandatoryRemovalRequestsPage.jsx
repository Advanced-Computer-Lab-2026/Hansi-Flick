import { useCallback, useEffect, useRef, useState } from 'react'
import { Search } from 'lucide-react'
import { toast } from 'sonner'
import DataTable from '@/components/DataTable'
import EmptyState from '@/components/EmptyState'
import PageHeader from '@/components/PageHeader'
import StudentId from '@/components/StudentId'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
// Req 67 (Mohy)
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
// End Req 67 (Mohy)
import { REQUEST_DECISION, REQUEST_DECISION_LABELS } from '@/constants'
import api, { getErrorMessage } from '@/lib/api'
// Req 68 (Mohy)
import { useSearchParams } from 'react-router'
import DecisionBadge from './DecisionBadge'
import RemovalRequestDetails from './RemovalRequestDetails'
import { formatDateTime } from './removal-format'
// End Req 68 (Mohy)
// Req 69 (Mohy)
import RemovalDecisionActions from './RemovalDecisionActions'
// End Req 69 (Mohy)

// Owner: Mohy (req 65). Every mandatory-course removal request, newest first. Reqs 66
// and 67 add search and filters through the same endpoint's query parameters.
const LIST_URL = '/students/mandatory-removal-requests/list'
// Req 66 (Mohy): wait this long after typing stops; the server refuses longer input.
const SEARCH_DEBOUNCE_MS = 300
const SEARCH_MAX_LENGTH = 100
// End Req 66 (Mohy)
// Req 67 (Mohy): Radix Select can't hold an empty value, so "all" means no filter.
const ALL = 'all'
const NO_FILTERS = Object.freeze({ advisor: ALL, status: ALL, from: '', to: '' })
const toParams = (filters = NO_FILTERS) =>
  Object.fromEntries(
    Object.entries(filters).filter(([, value]) => value && value !== ALL),
  )
// End Req 67 (Mohy)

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
    cell: ({ getValue }) => <DecisionBadge status={getValue()} />,
  },
  {
    accessorKey: 'createdAt',
    header: 'Submitted',
    cell: ({ getValue }) => formatDateTime(getValue()),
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
  // Req 67 (Mohy): filters apply at once; the Advisor options come with the list.
  const [filters, setFilters] = useState(NO_FILTERS)
  const [advisors, setAdvisors] = useState([])
  const setFilter = (name) => (value) => setFilters((current) => ({ ...current, [name]: value }))
  const filtersActive = Object.keys(NO_FILTERS).some((name) => filters[name] !== NO_FILTERS[name])
  const rangeReversed = Boolean(filters.from && filters.to && filters.from > filters.to)
  // End Req 67 (Mohy)
  // Req 68 (Mohy): the open request lives in the URL (?request=<id>), so a notification
  // link opens it directly and closing the sheet removes it.
  const [params, setParams] = useSearchParams()
  const selectedId = params.get('request')
  const selectRequest = (id) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current)
        if (id) next.set('request', id)
        else next.delete('request')
        return next
      },
      { replace: !id },
    )
  // End Req 68 (Mohy)
  // Req 69 (Mohy): bumped after a decision so the sheet refetches.
  const [detailsVersion, setDetailsVersion] = useState(0)
  // End Req 69 (Mohy)

  const load = useCallback(async ({ announce = false, search: text = '', filters: f } = {}) => {
    // Req 66 (Mohy): a newer search cancels the older request, so results never go stale.
    latest.current?.abort()
    const controller = new AbortController()
    latest.current = controller
    // End Req 66 (Mohy)
    setLoading(true)
    setError('')
    try {
      const { data } = await api.get(LIST_URL, {
        params: { ...(text ? { search: text } : {}), ...toParams(f) },
        signal: controller.signal,
      })
      setRequests(data.requests)
      // Req 67 (Mohy)
      setAdvisors(data.advisors ?? [])
      // End Req 67 (Mohy)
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
    // Req 67 (Mohy): a reversed range is explained next to the dates, not sent.
    if (rangeReversed) return
    // End Req 67 (Mohy)
    // Loads on open and again for each debounced search or filter change.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load({ search: query, filters })
    return () => latest.current?.abort()
  }, [load, query, filters, rangeReversed])

  const clearAll = () => {
    setSearch('')
    setFilters(NO_FILTERS)
  }
  const noMatches =
    !loading && !error && !rangeReversed && (query || filtersActive) && requests.length === 0

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title="Mandatory-course removals"
        breadcrumbs={[{ label: 'Requests', to: '/requests' }]}
        meta={<span>Newest first</span>}
        actions={
          <Button
            variant="outline"
            disabled={loading || rangeReversed}
            onClick={() => load({ announce: true, search: query, filters })}
          >
            Refresh
          </Button>
        }
      />
      <div className="flex flex-col gap-3">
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
        {/* Req 67 (Mohy) */}
        <div className="flex flex-wrap items-end gap-2.5">
          <Select value={filters.advisor} onValueChange={setFilter('advisor')}>
            <SelectTrigger className="h-9 w-auto min-w-48 bg-card" aria-label="Advisor">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All Advisors</SelectItem>
              {advisors.map((advisor) => (
                <SelectItem key={advisor._id} value={advisor._id}>
                  {advisor.fullName}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={filters.status} onValueChange={setFilter('status')}>
            <SelectTrigger className="h-9 w-auto min-w-40 bg-card" aria-label="Status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All statuses</SelectItem>
              {Object.values(REQUEST_DECISION).map((value) => (
                <SelectItem key={value} value={value}>
                  {REQUEST_DECISION_LABELS[value]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            Submitted from
            <Input
              type="date"
              value={filters.from}
              max={filters.to || undefined}
              onChange={(event) => setFilter('from')(event.target.value)}
              className="h-9 w-auto bg-card"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs text-muted-foreground">
            to
            <Input
              type="date"
              value={filters.to}
              min={filters.from || undefined}
              onChange={(event) => setFilter('to')(event.target.value)}
              className="h-9 w-auto bg-card"
            />
          </label>
          {filtersActive && (
            <Button variant="ghost" onClick={() => setFilters(NO_FILTERS)}>
              Clear filters
            </Button>
          )}
        </div>
        {rangeReversed && (
          <p role="alert" className="text-sm text-danger-foreground">
            The start date must be on or before the end date.
          </p>
        )}
        {/* End Req 67 (Mohy) */}
      </div>
      {error ? (
        <div role="alert">
          <EmptyState
            title="Could not load removal requests"
            description={error}
            action={
              <Button variant="outline" onClick={() => load({ search: query, filters })}>
                Try again
              </Button>
            }
          />
        </div>
      ) : noMatches ? (
        <EmptyState
          title="No matching requests"
          description={
            query
              ? `Nothing matches "${query}" with these filters. Try part of a student ID, a course code, or an Advisor's name or GUC email.`
              : 'No requests match these filters.'
          }
          action={
            <Button variant="outline" onClick={clearAll}>
              Clear search and filters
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
          onRowClick={(request) => selectRequest(request._id)}
          emptyState={{
            title: 'No removal requests',
            description: 'Requests Advisors submit to remove a mandatory course appear here.',
          }}
        />
      )}
      {/* Req 68 (Mohy): req 69 passes its approve/reject buttons as `actions`. */}
      <RemovalRequestDetails
        requestId={selectedId}
        onClose={() => selectRequest(null)}
        // Req 69 (Mohy): after a decision, refresh the sheet and the list.
        version={detailsVersion}
        actions={(request) => (
          <RemovalDecisionActions
            key={request._id}
            request={request}
            onDecided={() => {
              setDetailsVersion((value) => value + 1)
              load({ search: query, filters })
            }}
          />
        )}
      />
      {/* End Req 68 (Mohy) */}
    </div>
  )
}
