import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import EmptyState from '@/components/EmptyState'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import {
  DAY_LABELS,
  PREFERENCE_CATEGORIES,
  PREFERENCE_CATEGORY_LABELS,
  SEASON_LABELS,
  formatTimeRange,
} from '@/constants'
import api, { getErrorMessage } from '@/lib/api'

const dayLabel = (day) => DAY_LABELS[day] ?? day
const rangeLabel = ({ day, startTime, endTime }) =>
  `${day ? dayLabel(day) : 'Any day'} ${formatTimeRange(startTime, endTime)}`

// One tag per value, so the card shows only what the student filled in.
const TAGS = {
  [PREFERENCE_CATEGORIES.PREFERRED_DAYS]: (p) => p.preferredDays?.map(dayLabel),
  [PREFERENCE_CATEGORIES.AVOIDED_DAYS]: (p) => p.avoidedDays?.map(dayLabel),
  [PREFERENCE_CATEGORIES.DESIRED_DAYS_OFF]: (p) => p.desiredDaysOff?.map(dayLabel),
  [PREFERENCE_CATEGORIES.PREFERRED_GROUPS]: (p) => p.preferredGroups?.map((g) => `Group ${g}`),
  [PREFERENCE_CATEGORIES.PREFERRED_TIME_RANGES]: (p) => p.preferredTimeRanges?.map(rangeLabel),
  [PREFERENCE_CATEGORIES.AVOIDED_TIME_RANGES]: (p) => p.avoidedTimeRanges?.map(rangeLabel),
}
const AVOIDING = new Set([
  PREFERENCE_CATEGORIES.AVOIDED_DAYS,
  PREFERENCE_CATEGORIES.AVOIDED_TIME_RANGES,
])

const updatedFormat = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' })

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
    <section
      aria-label="Scheduling preferences"
      aria-busy={loading}
      className="flex flex-col gap-4 rounded-xl border bg-card p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2 className="font-display text-lg">Student preferences</h2>
          <p className="text-sm text-muted-foreground">
            {result?.term && `${SEASON_LABELS[result.term.season]} ${result.term.academicYear} · `}
            Followed when possible. Course rules always come first.
          </p>
        </div>
        <Button variant="outline" size="sm" disabled={loading} onClick={refresh}>
          Refresh
        </Button>
      </div>
      {loading ? (
        <div role="status" aria-label="Loading scheduling preferences">
          <Skeleton className="h-24 w-full" />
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
        <p className="text-sm text-muted-foreground">
          No preferences submitted for this term. You can still build the schedule.
        </p>
      ) : (
        <SubmittedPreferences preference={result.preference} />
      )}
    </section>
  )
}

// Ranked categories first (numbered, most important first), then the rest; a category
// the student left empty isn't shown.
export function SubmittedPreferences({ preference }) {
  const updatedAt = preference.updatedAt && new Date(preference.updatedAt)
  const ranked = preference.priorities ?? []
  const rows = [
    ...ranked,
    ...Object.values(PREFERENCE_CATEGORIES).filter((category) => !ranked.includes(category)),
  ]
    .map((category) => ({ category, tags: TAGS[category]?.(preference) ?? [] }))
    .filter((row) => row.tags.length)

  return (
    <div className="flex flex-col gap-4 text-sm">
      {rows.length ? (
        <dl className="flex flex-col gap-3">
          {rows.map(({ category, tags }) => {
            const rank = ranked.indexOf(category) + 1
            return (
              <div key={category} className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <dt className="flex w-44 shrink-0 items-center gap-2 text-muted-foreground">
                  {rank > 0 && (
                    <span
                      className="font-mono text-xs text-foreground"
                      aria-label={`Priority ${rank}`}
                    >
                      {rank}.
                    </span>
                  )}
                  {PREFERENCE_CATEGORY_LABELS[category]}
                </dt>
                <dd className="flex flex-wrap gap-1.5">
                  {tags.map((tag) => (
                    <Badge key={tag} variant={AVOIDING.has(category) ? 'outline' : 'secondary'}>
                      {tag}
                    </Badge>
                  ))}
                </dd>
              </div>
            )
          })}
        </dl>
      ) : (
        <p className="text-muted-foreground">No days, times or groups chosen.</p>
      )}
      {ranked.length > 0 && (
        <p className="text-xs text-muted-foreground">Numbers show the student’s priority order.</p>
      )}
      {preference.note && (
        <blockquote className="border-l-2 pl-3 break-words whitespace-pre-wrap">
          {preference.note}
        </blockquote>
      )}
      {updatedAt && !Number.isNaN(updatedAt.getTime()) && (
        <p className="text-xs text-muted-foreground">
          Last updated{' '}
          <time dateTime={updatedAt.toISOString()}>{updatedFormat.format(updatedAt)}</time>
        </p>
      )}
    </div>
  )
}
