import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import EmptyState from '@/components/EmptyState'
import StatusBadge from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { ADVISING_REASON_LABELS, ROLES } from '@/constants'
import { useAuth } from '@/context/auth-context'
import api, { getErrorMessage } from '@/lib/api'
import {
  describeAllowance,
  eligibilityBadge,
  eligibilityCourseLists,
  probationBadge,
  summarizeEligibility,
} from './advising-details-format'

const formatUpdate = (value) => {
  const date = value && new Date(value)
  return date && !Number.isNaN(date.getTime())
    ? new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(date)
    : '—'
}

function Panel({ title, children }) {
  return (
    <section className="space-y-3 rounded-xl border bg-card p-5" aria-label={title}>
      <h3 className="font-display text-base font-semibold">{title}</h3>
      {children}
    </section>
  )
}

function Detail({ children }) {
  return <p className="text-sm text-muted-foreground">{children}</p>
}

function AdvisingReasons({ reasons }) {
  if (!reasons?.length) return <Detail>No advising reason recorded</Detail>
  return (
    <ul className="space-y-1 text-sm font-medium">
      {reasons.map((reason) => (
        <li key={reason}>{ADVISING_REASON_LABELS[reason] ?? reason}</li>
      ))}
    </ul>
  )
}

function Probation({ probation, note, gpa }) {
  return (
    <div className="space-y-2">
      <StatusBadge {...probationBadge(probation)} />
      {note && <Detail>{note}</Detail>}
      {gpa != null && (
        <Detail>
          GPA: <span className="font-mono">{gpa}</span>
        </Detail>
      )}
    </div>
  )
}

function Allowance({ allowance }) {
  const { value, detail } = describeAllowance(allowance)
  return (
    <div className="space-y-1">
      <p className="text-sm font-medium">{value}</p>
      {detail && <Detail>{detail}</Detail>}
    </div>
  )
}

function ScheduleStatus({ workflow }) {
  if (!workflow?.status) return <Detail>—</Detail>
  return (
    <div className="space-y-2">
      <StatusBadge status={workflow.status} />
      <Detail>Blocking step: {workflow.blockingStep ?? 'None'}</Detail>
      <Detail>Last update: {formatUpdate(workflow.updatedAt)}</Detail>
    </div>
  )
}

function SemesterCourses({ listTitle, label, courses }) {
  return (
    <div className="space-y-1">
      <h5 className="text-sm font-medium text-muted-foreground">{label}:</h5>
      <div className="rounded-lg border">
        <Table aria-label={`${listTitle}, ${label}`}>
          <TableHeader>
            <TableRow>
              <TableHead>Course code</TableHead>
              <TableHead className="w-full whitespace-normal">Course name</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {courses.map(({ code, name }) => (
              <TableRow key={code}>
                <TableCell className="font-mono whitespace-nowrap">{code}</TableCell>
                <TableCell className="wrap-anywhere whitespace-normal">{name ?? '—'}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}

function BachelorEligibility({ eligibility }) {
  const lists = eligibilityCourseLists(eligibility)
  return (
    <div className="space-y-3">
      <StatusBadge {...eligibilityBadge(eligibility?.status)} />
      <p className="text-sm">{summarizeEligibility(eligibility)}</p>
      {lists.length > 0 && (
        <details className="rounded-lg border bg-card p-4">
          <summary className="cursor-pointer text-sm font-medium">View course details</summary>
          <div className="mt-4 space-y-4">
            {lists.map(({ title, courses, groups }) => (
              <div key={title} className="space-y-3">
                <h4 className="text-sm font-medium">
                  {title} ({courses.length})
                </h4>
                <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-2 2xl:grid-cols-3">
                  {groups.map(({ label, courses: grouped }) => (
                    <SemesterCourses
                      key={label}
                      listTitle={title}
                      label={label}
                      courses={grouped}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  )
}

function LoadError({ error, onRetry }) {
  const titles = {
    401: 'Please log in again',
    403: 'Access restricted',
    404: 'Student not found',
  }
  let action = (
    <Button variant="outline" onClick={onRetry}>
      Try again
    </Button>
  )
  if (error.status === 401) {
    action = (
      <Button asChild variant="outline">
        <Link to="/login">Log in</Link>
      </Button>
    )
  } else if (error.status === 403 || error.status === 404) {
    action = null
  }

  return (
    <div role="alert" className="rounded-xl border bg-card">
      <EmptyState
        title={titles[error.status] ?? 'Could not load advising details'}
        description={error.message}
        action={action}
      />
    </div>
  )
}

// Owner: Mohy (req 59). Read-only: everything shown is calculated by the server.
// Remount when the target changes so a previous student's details never appear.
export default function AdvisingDetails({ studentId }) {
  return <Details key={studentId} studentId={studentId} />
}

function Details({ studentId }) {
  const { user } = useAuth()
  const canViewActivity = [ROLES.COORDINATOR, ROLES.ADMINISTRATOR].includes(user?.role)
  const [details, setDetails] = useState(null)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(true)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    api
      .get(`/students/${studentId}/advising-details`, { signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return
        setDetails(data)
        if (reload > 0) toast.success('Advising details refreshed')
      })
      .catch((requestError) => {
        if (controller.signal.aborted) return
        const message = getErrorMessage(requestError, 'Could not load advising details')
        setError({ status: requestError?.response?.status, message })
        toast.error(message)
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [studentId, reload])

  const refresh = () => {
    setDetails(null)
    setError(null)
    setLoading(true)
    setReload((value) => value + 1)
  }

  return (
    <section className="space-y-5" aria-label="Advising details" aria-busy={loading}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-2">
          <h2 className="font-display text-xl font-semibold">Advising details</h2>
          <p className="max-w-2xl text-sm text-muted-foreground">
            The allowance, schedule status and eligibility are calculated by the system and cannot
            be set by hand.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canViewActivity && (
            <Button asChild variant="outline">
              <Link to={`/activity-history?studentId=${encodeURIComponent(studentId)}`}>
                Activity history
              </Link>
            </Button>
          )}
          <Button variant="outline" disabled={loading} onClick={refresh}>
            Refresh
          </Button>
        </div>
      </div>
      {loading ? (
        <div role="status" aria-label="Loading advising details" className="space-y-3">
          <Skeleton className="h-32 w-full" />
          <Skeleton className="h-32 w-full" />
        </div>
      ) : error ? (
        <LoadError error={error} onRetry={refresh} />
      ) : (
        <div className="grid gap-5 md:grid-cols-2">
          <Panel title="Advising reasons">
            <AdvisingReasons reasons={details?.advisingReasons} />
          </Panel>
          <Panel title="Probation">
            <Probation
              probation={details?.probation}
              note={details?.probationNote}
              gpa={details?.student?.gpa}
            />
          </Panel>
          <Panel title="Credit-hour allowance">
            <Allowance allowance={details?.allowance} />
          </Panel>
          <Panel title="Schedule status">
            <ScheduleStatus workflow={details?.workflow} />
          </Panel>
          <div className="md:col-span-2">
            <Panel title="Bachelor-project eligibility">
              <BachelorEligibility eligibility={details?.bachelorEligibility} />
            </Panel>
          </div>
        </div>
      )}
    </section>
  )
}
