import { useCallback, useEffect, useRef, useState } from 'react'
import { Search } from 'lucide-react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import DataTable from '@/components/DataTable'
import EmptyState from '@/components/EmptyState'
import PageHeader from '@/components/PageHeader'
import StatCard, { StatGroup } from '@/components/StatCard'
import StatusBadge from '@/components/StatusBadge'
import StudentId from '@/components/StudentId'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import {
  RECOVERY_PLAN_PROGRESS,
  RECOVERY_PLAN_PROGRESS_LABELS,
  RECOVERY_PLAN_STATUS,
  RECOVERY_PLAN_STATUS_LABELS,
} from '@/constants'
import api, { getErrorMessage } from '@/lib/api'
import { formatDateTime } from '@/pages/mandatory-removal/removal-format'
import { PlanStatusBadge, ProgressBadge } from '@/pages/student-workspace/RecoveryPlanParts'
import { formatGpa, termLabel } from '@/pages/student-workspace/recovery-plan-format'

// Owner: Mohy (MS3 Recovery). Every student on probation with their recovery plan for
// the current term. Search and filters run on the server; a row opens the student's
// workspace on the Recovery plan tab.

const DASHBOARD_URL = '/students/recovery-plans/dashboard'
const SEARCH_DEBOUNCE_MS = 300
const SEARCH_MAX_LENGTH = 100
// Radix Select can't hold an empty value, so "all" means no filter.
const ALL = 'all'
const NO_PLAN = 'none'
const NO_FILTERS = Object.freeze({ status: ALL, progress: ALL, advisor: ALL })
const toParams = (filters) =>
  Object.fromEntries(Object.entries(filters).filter(([, value]) => value && value !== ALL))

const columns = [
  {
    id: 'student',
    header: 'Student',
    accessorFn: (row) => `${row.student.fullName ?? ''} ${row.student.studentId ?? ''}`,
    cell: ({ row }) => (
      <div className="flex flex-col gap-0.5">
        <span>{row.original.student.fullName}</span>
        <StudentId studentId={row.original.student.studentId} />
      </div>
    ),
  },
  {
    id: 'advisor',
    header: 'Advisor',
    accessorFn: (row) => row.advisor?.fullName ?? '',
    cell: ({ row }) => row.original.advisor?.fullName ?? 'Not assigned',
  },
  { accessorKey: 'gpa', header: 'GPA', cell: ({ getValue }) => formatGpa(getValue()) },
  {
    accessorKey: 'planStatus',
    header: 'Plan',
    cell: ({ row }) =>
      row.original.planStatus === NO_PLAN ? (
        <StatusBadge label="No plan" tone="warning" />
      ) : (
        <div className="flex flex-col gap-1">
          <PlanStatusBadge status={row.original.planStatus} />
          <span className="font-mono text-xs text-muted-foreground">{row.original.reference}</span>
        </div>
      ),
  },
  {
    accessorKey: 'progress',
    header: 'Progress',
    cell: ({ getValue }) => (getValue() ? <ProgressBadge progress={getValue()} /> : '—'),
  },
  {
    id: 'gpaTarget',
    header: 'Target / projected',
    accessorFn: (row) => row.projectedGpa ?? Infinity,
    cell: ({ row }) =>
      row.original.planStatus === NO_PLAN
        ? '—'
        : `${formatGpa(row.original.targetGpa)} / ${formatGpa(row.original.projectedGpa)}`,
  },
  {
    accessorKey: 'lastCheckedAt',
    header: 'Last checked',
    cell: ({ getValue }) => (getValue() ? formatDateTime(getValue()) : 'Not yet'),
  },
]

export default function RecoveryPlansDashboardPage() {
  const navigate = useNavigate()
  const [result, setResult] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [filters, setFilters] = useState(NO_FILTERS)
  const latest = useRef(null)
  const setFilter = (name) => (value) => setFilters((current) => ({ ...current, [name]: value }))
  const filtersActive = Object.keys(NO_FILTERS).some((name) => filters[name] !== NO_FILTERS[name])

  const load = useCallback(async ({ announce = false, search: text = '', filters: f } = {}) => {
    // A newer search cancels the older request, so results never go stale.
    latest.current?.abort()
    const controller = new AbortController()
    latest.current = controller
    setLoading(true)
    setError('')
    try {
      const { data } = await api.get(DASHBOARD_URL, {
        params: { ...(text ? { search: text } : {}), ...toParams(f ?? NO_FILTERS) },
        signal: controller.signal,
      })
      setResult(data)
      if (announce) toast.success('Recovery plans refreshed')
    } catch (err) {
      if (controller.signal.aborted) return
      const message = getErrorMessage(err, 'Could not load recovery plans')
      setError(message)
      toast.error(message)
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }, [])

  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [search])

  useEffect(() => {
    // Loads on open and again for each debounced search or filter change.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load({ search: query, filters })
    return () => latest.current?.abort()
  }, [load, query, filters])

  const clearAll = () => {
    setSearch('')
    setFilters(NO_FILTERS)
  }
  const rows = result?.rows ?? []
  const counters = result?.counters
  const noMatches = !loading && !error && (query || filtersActive) && rows.length === 0

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title="Recovery plans"
        breadcrumbs={[{ label: 'Students', to: '/students' }]}
        meta={result?.term && <span>Every student on probation · {termLabel(result.term)}</span>}
        actions={
          <Button
            variant="outline"
            disabled={loading}
            onClick={() => load({ announce: true, search: query, filters })}
          >
            Refresh
          </Button>
        }
      />

      {counters ? (
        <StatGroup>
          <StatCard label="On probation" value={counters.onProbation} />
          <StatCard
            label="No plan"
            value={counters.noPlan}
            tone={counters.noPlan ? 'warning' : 'default'}
          />
          <StatCard label="Waiting for acceptance" value={counters.waitingForAcceptance} />
          <StatCard
            label="On track"
            value={counters.onTrack}
            tone={counters.onTrack ? 'success' : 'default'}
          />
          <StatCard
            label="Off track"
            value={counters.offTrack}
            tone={counters.offTrack ? 'danger' : 'default'}
          />
        </StatGroup>
      ) : (
        !error && <Skeleton className="h-24 w-full" />
      )}

      <div className="flex flex-col gap-3">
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
            placeholder="Search by student ID or name"
            aria-label="Search by student ID or name"
            className="pl-9"
          />
        </div>
        <div className="flex flex-wrap items-end gap-2.5">
          <Select value={filters.status} onValueChange={setFilter('status')}>
            <SelectTrigger className="h-9 w-auto min-w-40 bg-card" aria-label="Plan status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All plan statuses</SelectItem>
              <SelectItem value={NO_PLAN}>No plan</SelectItem>
              {Object.values(RECOVERY_PLAN_STATUS).map((value) => (
                <SelectItem key={value} value={value}>
                  {RECOVERY_PLAN_STATUS_LABELS[value]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={filters.progress} onValueChange={setFilter('progress')}>
            <SelectTrigger className="h-9 w-auto min-w-40 bg-card" aria-label="Progress">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All progress</SelectItem>
              {Object.values(RECOVERY_PLAN_PROGRESS).map((value) => (
                <SelectItem key={value} value={value}>
                  {RECOVERY_PLAN_PROGRESS_LABELS[value]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={filters.advisor} onValueChange={setFilter('advisor')}>
            <SelectTrigger className="h-9 w-auto min-w-48 bg-card" aria-label="Advisor">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All Advisors</SelectItem>
              {(result?.advisors ?? []).map((advisor) => (
                <SelectItem key={advisor._id} value={advisor._id}>
                  {advisor.fullName}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {filtersActive && (
            <Button variant="ghost" onClick={() => setFilters(NO_FILTERS)}>
              Clear filters
            </Button>
          )}
        </div>
      </div>

      {error ? (
        <div role="alert">
          <EmptyState
            title="Could not load recovery plans"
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
          title="No matching students"
          description={
            query
              ? `Nothing matches "${query}" with these filters. Try part of a student ID or name.`
              : 'No students on probation match these filters.'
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
          data={rows}
          loading={loading}
          searchable={false}
          onRowClick={(row) => navigate(`/students/${row.student._id}?tab=recovery-plan`)}
          emptyState={{
            title: 'No students on probation',
            description: 'Students whose GPA puts them on probation appear here.',
          }}
        />
      )}
    </div>
  )
}
