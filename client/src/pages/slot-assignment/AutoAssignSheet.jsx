import { useEffect, useState } from 'react'
import { Check, X } from 'lucide-react'
import { toast } from 'sonner'
import EmptyState from '@/components/EmptyState'
import StatusBadge from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import {
  DAY_LABELS,
  PREFERENCE_CATEGORY_LABELS,
  SLOT_TYPE_LABELS,
  formatTimeRange,
} from '@/constants'
import api, { getErrorMessage } from '@/lib/api'
import { cn } from '@/lib/utils'

// Owner: Goda (Sprint 3, feature 4). "Auto-assign slots": up to three clash-free weeks
// for the courses still missing slots, using only groups with seats, scored against
// the student's ranked preferences with a line per preference. The Advisor applies
// one; every rule is checked again on the server, and slots can still be changed by
// hand afterwards.

const scoreTone = (score) =>
  score == null ? 'neutral' : score >= 80 ? 'success' : score >= 50 ? 'warning' : 'danger'

const days = (list) => (list.length ? list.map((day) => DAY_LABELS[day]).join(', ') : 'None')

const meetingText = (meeting) =>
  `${DAY_LABELS[meeting.day]} ${formatTimeRange(meeting.startTime, meeting.endTime)}`

function OptionCard({ option, index, applying, onApply }) {
  return (
    <article className="flex flex-col gap-4 rounded-xl border bg-card p-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h3 className="font-display text-xl font-semibold">Option {index + 1}</h3>
          <StatusBadge
            label={option.score == null ? 'No preferences to score' : `${option.score}% match`}
            tone={scoreTone(option.score)}
          />
          {option.unplaced.length > 0 && (
            <StatusBadge
              tone="warning"
              label={`${option.unplaced.length} ${option.unplaced.length === 1 ? 'course' : 'courses'} left out`}
            />
          )}
        </div>
        <Button onClick={onApply} disabled={applying !== null}>
          {applying === index ? 'Applying…' : 'Apply this option'}
        </Button>
      </header>

      {/* Left-out courses first, so they're seen before applying. */}
      {option.unplaced.length > 0 && (
        <div className="rounded-lg bg-warning p-3 text-sm text-warning-foreground">
          {option.unplaced.map((item) => (
            <p key={item.code}>
              <span className="font-mono">{item.code}</span> isn&apos;t included: {item.reason}.
              Assign it by hand.
            </p>
          ))}
        </div>
      )}

      <dl className="grid gap-3 text-sm sm:grid-cols-2">
        <div className="flex flex-col gap-0.5">
          <dt className="text-xs text-muted-foreground">On campus</dt>
          <dd>{days(option.daysOnCampus)}</dd>
        </div>
        <div className="flex flex-col gap-0.5">
          <dt className="text-xs text-muted-foreground">Days off</dt>
          <dd>{days(option.daysOff)}</dd>
        </div>
      </dl>

      {option.reasons.length > 0 && (
        <ul className="flex flex-col gap-1.5 text-sm">
          {option.reasons.map((reason, i) => (
            <li key={i} className="flex items-start gap-2">
              {reason.met ? (
                <Check
                  className="mt-0.5 size-4 shrink-0 text-success-foreground"
                  aria-label="Met"
                />
              ) : (
                <X className="mt-0.5 size-4 shrink-0 text-danger-foreground" aria-label="Not met" />
              )}
              <span>
                {reason.text}
                <span className="text-muted-foreground">
                  {' '}
                  · {PREFERENCE_CATEGORY_LABELS[reason.category]}
                </span>
              </span>
            </li>
          ))}
        </ul>
      )}

      <table className="w-full text-sm">
        <thead>
          <tr className="border-b text-left text-xs text-muted-foreground">
            <th className="py-1.5 pr-3 font-normal">Course</th>
            <th className="py-1.5 pr-3 font-normal">Group</th>
            <th className="py-1.5 font-normal">Meets</th>
          </tr>
        </thead>
        <tbody>
          {option.picks.flatMap((pick) =>
            pick.slots.map((slot, i) => (
              <tr key={slot._id} className="border-b last:border-0">
                <td className="py-1.5 pr-3 font-mono">{i === 0 ? pick.code : ''}</td>
                <td className="py-1.5 pr-3">
                  {SLOT_TYPE_LABELS[slot.slotType]} {slot.groupNumber}
                  <span className="text-xs text-muted-foreground">
                    {' '}
                    · {slot.seatsLeft} seats left
                  </span>
                </td>
                <td className="py-1.5 font-mono text-xs">
                  {slot.meetings.map(meetingText).join(' · ')}
                </td>
              </tr>
            )),
          )}
        </tbody>
      </table>
    </article>
  )
}

// `requestKey` changes every time the sheet is opened, and `reload` after a failed
// apply, so the options are always rebuilt from the current draft and seats.
export default function AutoAssignSheet({
  open,
  onOpenChange,
  requestKey,
  studentId,
  studentName,
  onApplied,
  termId,
}) {
  const [result, setResult] = useState({ key: null, data: null, error: '' })
  const [applying, setApplying] = useState(null)
  const [reload, setReload] = useState(0)
  const key = `${requestKey}-${reload}`

  useEffect(() => {
    if (!open) return
    let active = true
    api
      .get(`/slot-assignments/${studentId}/auto-options`, {
        params: termId ? { term: termId } : undefined,
      })
      .then(({ data }) => active && setResult({ key, data, error: '' }))
      .catch(
        (error) =>
          active &&
          setResult({
            key,
            data: null,
            error: getErrorMessage(error, 'Could not build options'),
          }),
      )
    return () => {
      active = false
    }
  }, [open, studentId, key, termId])

  const current = result.key === key ? result : null
  const state = { loading: open && !current, data: current?.data, error: current?.error }

  async function apply(option, index) {
    setApplying(index)
    try {
      const { data, message } = await api.post(
        `/slot-assignments/${studentId}/auto-assign`,
        {
          picks: option.picks.map((pick) => ({
            courseId: pick.courseId,
            slotIds: pick.slots.map((slot) => slot._id),
          })),
        },
        { params: termId ? { term: termId } : undefined },
      )
      const leftOut = option.unplaced.map((item) => item.code)
      if (leftOut.length)
        toast.warning(
          `${message}. ${leftOut.join(', ')} still ${leftOut.length === 1 ? 'needs' : 'need'} slots: assign ${leftOut.length === 1 ? 'it' : 'them'} by hand.`,
        )
      else toast.success(message)
      onApplied(data)
      onOpenChange(false)
    } catch (error) {
      // Seats or the draft changed since the options were built: build them again.
      toast.error(
        `${getErrorMessage(error, 'Could not apply this option')}. The options were refreshed.`,
      )
      setReload((value) => value + 1)
    } finally {
      setApplying(null)
    }
  }

  const { data } = state
  const preference = data?.preference
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="flex flex-col gap-0 overflow-y-auto data-[side=right]:w-full data-[side=right]:sm:max-w-3xl">
        <SheetHeader className="border-b p-6">
          <SheetTitle className="font-display text-2xl">Auto-assign slots</SheetTitle>
          <SheetDescription>
            Clash-free weeks for {studentName}&apos;s courses that still miss slots, using only
            groups with free seats. You can still change any slot by hand afterwards.
          </SheetDescription>
        </SheetHeader>

        <div className="flex flex-1 flex-col gap-5 p-6">
          {state.loading ? (
            <>
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-64 w-full" />
            </>
          ) : state.error ? (
            <EmptyState title="No options" description={state.error} />
          ) : (
            data && (
              <>
                <p
                  className={cn(
                    'rounded-lg p-3 text-sm',
                    preference?.submitted ? 'bg-muted' : 'bg-warning text-warning-foreground',
                  )}
                >
                  {preference?.submitted
                    ? preference.priorities.length
                      ? `Scored against ${studentName}'s preferences, most important first: ${preference.priorities.map((p) => PREFERENCE_CATEGORY_LABELS[p]).join(' › ')}.`
                      : `Scored against ${studentName}'s preferences.`
                    : `${studentName} hasn't submitted preferences, so the options with the fewest days on campus come first.`}
                </p>
                {data.options.length === 0 ? (
                  <div className="flex flex-col gap-3">
                    <EmptyState
                      title="No clash-free option"
                      description="No course that still misses slots can be placed with groups that have free seats. Assign the slots by hand to see each clash."
                    />
                    {data.courses.some((course) => course.blockedReason) && (
                      <ul className="flex flex-col gap-1 rounded-lg bg-muted p-3 text-sm">
                        {data.courses
                          .filter((course) => course.blockedReason)
                          .map((course) => (
                            <li key={course.courseId}>
                              <span className="font-mono">{course.code}</span>:{' '}
                              {course.blockedReason}
                            </li>
                          ))}
                      </ul>
                    )}
                  </div>
                ) : (
                  data.options.map((option, index) => (
                    <OptionCard
                      key={index}
                      option={option}
                      index={index}
                      applying={applying}
                      onApply={() => apply(option, index)}
                    />
                  ))
                )}
              </>
            )
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}
