import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import EmptyState from '@/components/EmptyState'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { DAY_LABELS, PREFERENCE_CATEGORY_LABELS, SEASON_LABELS, formatTimeRange } from '@/constants'
import api, { getErrorMessage } from '@/lib/api'

const formatDays = (days) =>
  days?.length ? days.map((day) => DAY_LABELS[day] ?? day).join(', ') : 'None selected'

function TimeRanges({ ranges }) {
  if (!ranges?.length) return 'None selected'
  return (
    <ul className="space-y-1">
      {ranges.map(({ day, startTime, endTime }, index) => (
        <li key={index}>
          {day ? (DAY_LABELS[day] ?? day) : 'Any day'} ·{' '}
          <span className="font-mono">{formatTimeRange(startTime, endTime)}</span>
        </li>
      ))}
    </ul>
  )
}

function PreferenceValue({ label, children }) {
  return (
    <div className="space-y-1">
      <dt className="text-muted-foreground">{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}

// Owner: Mohy (req 58). Reuse in the future draft editor with its termId.
// Remount when the target changes so a previous student's preferences never appear.
export default function SchedulingPreferences({ studentId, termId }) {
  return (
    <Preferences
      key={`${studentId}:${termId ?? 'current'}`}
      studentId={studentId}
      termId={termId}
    />
  )
}

function Preferences({ studentId, termId }) {
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    api
      .get(`/students/${studentId}/preferences`, {
        signal: controller.signal,
        params: termId ? { term: termId } : undefined,
      })
      .then(({ data }) => {
        if (controller.signal.aborted) return
        setResult(data)
        if (reload > 0) toast.success('Scheduling preferences refreshed')
      })
      .catch((error) => {
        if (controller.signal.aborted) return
        const message = getErrorMessage(error, 'Could not load scheduling preferences')
        setError(message)
        toast.error(message)
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [studentId, termId, reload])

  const refresh = () => {
    setResult(null)
    setError('')
    setLoading(true)
    setReload((value) => value + 1)
  }

  return (
    <section className="space-y-5" aria-label="Scheduling preferences" aria-busy={loading}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-2">
          <h2 className="font-display text-xl font-semibold">Submitted scheduling preferences</h2>
          {result?.term && (
            <p className="text-sm text-muted-foreground">
              {SEASON_LABELS[result.term.season]} {result.term.academicYear}
            </p>
          )}
          <p className="max-w-2xl text-sm text-muted-foreground">
            Preferences may be satisfied when feasible. Mandatory courses, prerequisites, published
            offerings, capacity, timetable-clash rules, credit-hour limits and approved extra-hour
            rules take precedence.
          </p>
        </div>
        <Button variant="outline" disabled={loading} onClick={refresh}>
          Refresh
        </Button>
      </div>
      {loading ? (
        <div role="status" aria-label="Loading scheduling preferences" className="space-y-3">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      ) : error ? (
        <div role="alert">
          <EmptyState
            title="Could not load preferences"
            description={error}
            action={
              <Button variant="outline" onClick={refresh}>
                Try again
              </Button>
            }
          />
        </div>
      ) : !result?.preference ? (
        <div className="rounded-xl border bg-card">
          <EmptyState
            title="No preferences submitted"
            description="This student has not submitted preferences for this term. You can still create or update their schedule using the academic and scheduling rules."
          />
        </div>
      ) : (
        <SubmittedPreferences preference={result.preference} />
      )}
    </section>
  )
}

export function SubmittedPreferences({ preference }) {
  const updatedAt = preference.updatedAt && new Date(preference.updatedAt)
  return (
    <div className="space-y-5 rounded-xl border bg-card p-5">
      <p className="text-sm text-muted-foreground">
        Last updated:{' '}
        {updatedAt && !Number.isNaN(updatedAt.getTime()) ? (
          <time dateTime={updatedAt.toISOString()} className="font-mono">
            {new Intl.DateTimeFormat('en-GB', {
              dateStyle: 'medium',
              timeStyle: 'long',
            }).format(updatedAt)}
          </time>
        ) : (
          'Not available'
        )}
      </p>
      <dl className="grid gap-4 text-sm sm:grid-cols-2">
        <PreferenceValue label="Preferred days">
          {formatDays(preference.preferredDays)}
        </PreferenceValue>
        <PreferenceValue label="Avoided days">{formatDays(preference.avoidedDays)}</PreferenceValue>
        <PreferenceValue label="Desired days off">
          {formatDays(preference.desiredDaysOff)}
        </PreferenceValue>
        <PreferenceValue label="Preferred groups">
          {preference.preferredGroups?.length
            ? preference.preferredGroups.map((group) => `Group ${group}`).join(', ')
            : 'None selected'}
        </PreferenceValue>
        <PreferenceValue label="Preferred times">
          <TimeRanges ranges={preference.preferredTimeRanges} />
        </PreferenceValue>
        <PreferenceValue label="Avoided times">
          <TimeRanges ranges={preference.avoidedTimeRanges} />
        </PreferenceValue>
      </dl>
      <div className="space-y-2 text-sm">
        <h3 className="font-display font-semibold">Priority order</h3>
        {preference.priorities?.length ? (
          <>
            <p className="text-muted-foreground">
              Most important first. Unranked categories have no submitted priority.
            </p>
            <ol className="list-decimal space-y-1 pl-5">
              {preference.priorities.map((category) => (
                <li key={category}>{PREFERENCE_CATEGORY_LABELS[category] ?? category}</li>
              ))}
            </ol>
          </>
        ) : (
          <p className="text-muted-foreground">No priority order submitted</p>
        )}
      </div>
      <div className="space-y-2 text-sm">
        <h3 className="font-display font-semibold">Student note</h3>
        <p className="break-words whitespace-pre-wrap">{preference.note || 'No note submitted'}</p>
      </div>
    </div>
  )
}
