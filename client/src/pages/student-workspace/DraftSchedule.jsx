import { useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import EmptyState from '@/components/EmptyState'
import StatusBadge from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { SEASON_LABELS } from '@/constants'
import api, { getErrorMessage } from '@/lib/api'
// Req 63 (Mohy)
import MandatoryCourses from './MandatoryCourses'
// End Req 63 (Mohy)
// Req 70 (Mohy)
import EligibleCourses from './EligibleCourses'
// End Req 70 (Mohy)
import SchedulingPreferences from './SchedulingPreferences'

const dateTime = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' })

function formatDateTime(value) {
  const date = value && new Date(value)
  if (!date || Number.isNaN(date.getTime())) return null
  return <time dateTime={date.toISOString()}>{dateTime.format(date)}</time>
}

const termLabel = (term) => `${SEASON_LABELS[term.season] ?? term.season} ${term.academicYear}`

function Detail({ label, children }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium break-words">{children ?? '—'}</dd>
    </div>
  )
}

// Owner: Mohy (req 62). Create an open draft schedule for an advising student while
// seeing their submitted preferences (req 58). Every rule is checked by the server;
// this view only shows the server's canCreate answer and reason.
// Remount when the student changes so another student's draft never appears.
// onCreated(result) runs after a successful create, so the page can refresh other
// views that show the derived workflow status.
export default function DraftSchedule({ studentId, onCreated }) {
  return <Draft key={studentId} studentId={studentId} onCreated={onCreated} />
}

function Draft({ studentId, onCreated }) {
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [actionError, setActionError] = useState('')
  const [loading, setLoading] = useState(true)
  const [creating, setCreating] = useState(false)
  const [reload, setReload] = useState(0)
  // Blocks a second request even before React re-renders the disabled button.
  const sending = useRef(false)
  const reasonId = useId()

  useEffect(() => {
    const controller = new AbortController()
    api
      .get(`/students/${studentId}/draft-schedule`, { signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) setResult(data)
      })
      .catch((error) => {
        if (controller.signal.aborted) return
        const message = getErrorMessage(error, 'Could not load the draft schedule')
        setError(message)
        toast.error(message)
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [studentId, reload])

  const refresh = () => {
    setLoading(true)
    setError('')
    setReload((value) => value + 1)
  }

  const createDraft = async () => {
    if (sending.current || !result?.canCreate?.allowed) return
    sending.current = true
    setCreating(true)
    setActionError('')
    try {
      // The draft is created for the same term the panel shows.
      const { data, message } = await api.post(`/students/${studentId}/draft-schedule`, {
        term: result.term._id,
      })
      // Show the new draft at once, then re-read canCreate (and its reason) from the server.
      setResult((previous) => ({ ...previous, ...data, canCreate: { allowed: false } }))
      toast.success(message || 'Draft schedule created')
      refresh()
      onCreated?.(data)
    } catch (error) {
      const message = getErrorMessage(error, 'Could not create the draft schedule')
      setActionError(message)
      toast.error(message)
      // Show what the database now holds (for example, a draft created by someone else).
      refresh()
    } finally {
      sending.current = false
      setCreating(false)
    }
  }

  if (loading && !result) {
    return (
      <div role="status" aria-label="Loading draft schedule" className="space-y-3">
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  if (error) {
    return (
      <div role="alert">
        <EmptyState
          title="Could not load the draft schedule"
          description={error}
          action={
            <Button variant="outline" onClick={refresh}>
              Try again
            </Button>
          }
        />
      </div>
    )
  }

  const { term, schedule, canCreate } = result
  const blockedReason = canCreate?.allowed ? null : canCreate?.reason

  return (
    <div className="space-y-6">
      <section aria-label="Draft schedule" className="space-y-5 rounded-xl border bg-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 className="font-display text-lg">Draft schedule</h2>
            <p className="text-sm text-muted-foreground">
              Create an open draft for this term. Courses are added to it afterwards; submitted
              preferences are shown below and never override academic or scheduling rules.
            </p>
          </div>
          <div className="flex flex-col items-end gap-2">
            <Button
              onClick={createDraft}
              disabled={creating || loading || !canCreate?.allowed}
              aria-busy={creating || undefined}
              aria-describedby={blockedReason ? reasonId : undefined}
            >
              {creating ? 'Creating draft…' : 'Create draft'}
            </Button>
            {blockedReason && (
              <p id={reasonId} className="max-w-xs text-right text-sm text-muted-foreground">
                {blockedReason}
              </p>
            )}
            {schedule && (
              <Button variant="outline" asChild>
                <Link to={`/students/${studentId}/schedule-builder?term=${term._id}`}>
                  Continue in schedule builder
                </Link>
              </Button>
            )}
          </div>
        </div>

        <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
          <Detail label="Term">{termLabel(term)}</Detail>
          <Detail label="Status">
            {schedule ? (
              <span className="inline-flex flex-wrap items-center gap-2">
                <StatusBadge status={schedule.status} />
                {schedule.reopenedAt && <span>(reopened)</span>}
              </span>
            ) : (
              'No schedule for this term yet'
            )}
          </Detail>
          <Detail label="Created by">{schedule?.createdBy?.fullName}</Detail>
          <Detail label="Created">{schedule && formatDateTime(schedule.createdAt)}</Detail>
          {schedule && <Detail label="Courses">{schedule.entries.length}</Detail>}
          {schedule?.reopenedAt && (
            <Detail label="Reopened">{formatDateTime(schedule.reopenedAt)}</Detail>
          )}
          {schedule?.reopenedAt && schedule.reopenReason && (
            <div className="col-span-2 sm:col-span-4">
              <Detail label="Reopen reason">{schedule.reopenReason}</Detail>
            </div>
          )}
        </dl>

        {actionError && (
          <p role="alert" className="rounded-lg bg-warning p-3 text-sm text-warning-foreground">
            {actionError}
          </p>
        )}
      </section>

      {/* Req 63 (Mohy): same term as the draft above. Remounts when a draft is created
          or its status changes; a save refreshes the course count above. */}
      <MandatoryCourses
        key={`${schedule?._id ?? 'no-draft'}:${schedule?.status ?? ''}`}
        studentId={studentId}
        termId={term._id}
        onSaved={refresh}
      />
      {/* End Req 63 (Mohy) */}

      {/* Req 70 (Mohy): same term. Remounts after every draft refresh (create, mandatory
          save) so the hours and inDraft flags match the saved draft. */}
      <EligibleCourses key={reload} studentId={studentId} termId={term._id} />
      {/* End Req 70 (Mohy) */}

      {/* Same term as the draft above, taken from the draft-schedule response. */}
      <SchedulingPreferences studentId={studentId} termId={term._id} />
    </div>
  )
}
