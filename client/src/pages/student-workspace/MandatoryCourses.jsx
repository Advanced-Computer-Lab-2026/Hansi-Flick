import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import ConfirmDialog from '@/components/ConfirmDialog'
import { StepFooter } from '@/components/ScheduleSteps'
import EmptyState from '@/components/EmptyState'
import StatusBadge from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { REQUEST_DECISION } from '@/constants'
import api, { getErrorMessage } from '@/lib/api'
import { cn } from '@/lib/utils'

// Owner: Mohy (req 63). Select which failed and unattended courses (req 61) go into
// the advising student's draft (req 62). Mandatory courses use the credit-hour
// allowance (req 59) first. Every rule is checked by the server; the hours shown here
// are a preview of the selection, and the server's answer always wins.

// Same wording and behaviour as req 60's bachelor-project panel: a muted "Not
// available: ..." note before any click, and a clear message when the server can't
// be reached. (Kept local because req 60 is on another branch; share it once both
// are merged.)
const notAvailable = (reason) =>
  `Not available: ${reason.charAt(0).toLowerCase()}${reason.slice(1)}${/[.!?]$/.test(reason) ? '' : '.'}`
const OFFLINE_MESSAGE = "Can't reach the server. Check your connection and try again."
const isUnreachable = (error) =>
  error?.code !== 'ERR_CANCELED' &&
  (!error?.response ||
    (error.response.status >= 500 && typeof error.response.data?.message !== 'string'))
const messageFor = (error, fallback) =>
  isUnreachable(error) ? OFFLINE_MESSAGE : getErrorMessage(error, fallback)

const hoursText = (hours) => `${hours} hour${hours === 1 ? '' : 's'}`
const sameSet = (a, b) => a.size === b.size && [...a].every((value) => b.has(value))

// A disabled button can't be hovered or focused, so a focusable wrapper carries the
// tooltip; the same text is in the inline note the button points to.
function ActionButton({ unavailable, noteId, ...props }) {
  if (!unavailable) return <Button {...props} />
  return <UnavailableButton unavailable={unavailable} noteId={noteId} {...props} />
}

function UnavailableButton({ unavailable, noteId, children, ...props }) {
  const [open, setOpen] = useState(false)
  return (
    <Tooltip open={open} onOpenChange={setOpen}>
      <TooltipTrigger asChild>
        <span
          tabIndex={0}
          aria-describedby={noteId}
          className="inline-flex cursor-not-allowed"
          onPointerEnter={() => setOpen(true)}
          onPointerLeave={() => setOpen(false)}
          onFocus={() => setOpen(true)}
        >
          <Button {...props} disabled onClick={undefined}>
            {children}
          </Button>
        </span>
      </TooltipTrigger>
      <TooltipContent>{unavailable}</TooltipContent>
    </Tooltip>
  )
}

// A row whose course can't be ticked: the same focusable wrapper and tooltip as the
// Save button, with the inline "Not available: ..." note it points to.
function RowCheckbox({ unavailable, noteId, className, ...props }) {
  const [open, setOpen] = useState(false)
  if (!unavailable) return <Checkbox className={className} {...props} />
  return (
    <Tooltip open={open} onOpenChange={setOpen}>
      <TooltipTrigger asChild>
        <span
          tabIndex={0}
          aria-label={unavailable}
          aria-describedby={noteId}
          className={cn('inline-flex shrink-0 cursor-not-allowed', className)}
          onPointerEnter={() => setOpen(true)}
          onPointerLeave={() => setOpen(false)}
          onFocus={() => setOpen(true)}
        >
          <Checkbox {...props} disabled />
        </span>
      </TooltipTrigger>
      <TooltipContent>{unavailable}</TooltipContent>
    </Tooltip>
  )
}

// One block per credit hour: mandatory, then other courses, then what is free. Hours
// over the allowance are shown in the problem color. No widths or inline styles.
function HoursBar({ allowance, mandatory, other }) {
  const used = mandatory + other
  const total = Math.max(allowance, used)
  const blocks = Array.from({ length: total }, (_, index) => {
    if (index >= allowance) return 'bg-danger-foreground'
    if (index < mandatory) return 'bg-primary'
    if (index < used) return 'bg-course-3-foreground'
    return 'bg-muted'
  })
  return (
    <div
      role="img"
      aria-label={`${hoursText(used)} of ${hoursText(allowance)} used: ${hoursText(mandatory)} mandatory, ${hoursText(other)} other`}
      className="flex h-3 w-full gap-px"
    >
      {blocks.map((tone, index) => (
        <span key={index} className={cn('h-full flex-1 rounded-sm', tone)} />
      ))}
    </div>
  )
}

function Legend({ tone, label, value }) {
  return (
    <div className="flex items-center gap-2 text-sm">
      <span aria-hidden="true" className={cn('size-3 shrink-0 rounded-sm', tone)} />
      <span className="text-muted-foreground">{label}</span>
      <span className="font-medium">{value}</span>
    </div>
  )
}

// Remount when the student, term or draft changes so another draft's selection never
// shows. onSaved(result) lets the draft panel refresh its course count.
// onNext (Layal, schedule builder cards): the main button becomes "Save and
// continue" (or "Next" when nothing changed) and moves on after saving. onEmpty runs
// when the student has no mandatory courses, so the builder can skip this card.
export default function MandatoryCourses({ studentId, termId, onSaved, onNext, onEmpty }) {
  return (
    <Mandatory
      key={`${studentId}:${termId}`}
      {...{ studentId, termId, onSaved, onNext, onEmpty }}
    />
  )
}

function Mandatory({ studentId, termId, onSaved, onNext, onEmpty }) {
  const [result, setResult] = useState(null)
  const [checked, setChecked] = useState(new Set())
  const [error, setError] = useState('')
  const [actionError, setActionError] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [reload, setReload] = useState(0)
  const sending = useRef(false)
  const continueAfterSave = useRef(false)
  // The latest onEmpty, so a new function from the parent doesn't refetch the list.
  const onEmptyRef = useRef(onEmpty)
  useEffect(() => {
    onEmptyRef.current = onEmpty
  })
  const noteId = useId()

  useEffect(() => {
    const controller = new AbortController()
    api
      .get(`/students/${studentId}/mandatory-courses`, {
        params: termId ? { term: termId } : undefined,
        signal: controller.signal,
      })
      .then(({ data }) => {
        if (controller.signal.aborted) return
        setResult(data)
        setChecked(savedSelection(data))
        setError('')
        if (!data.candidates.length && !data.staleMandatory.length) onEmptyRef.current?.()
      })
      .catch((error) => {
        if (controller.signal.aborted) return
        const message = messageFor(error, 'Could not load the mandatory courses')
        setError(message)
        toast.error(message)
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [studentId, termId, reload])

  const refresh = () => {
    setLoading(true)
    setReload((value) => value + 1)
  }

  const view = useMemo(() => (result ? describe(result, checked) : null), [result, checked])

  const toggle = (courseId, value) =>
    setChecked((previous) => {
      const next = new Set(previous)
      if (value) next.add(courseId)
      else next.delete(courseId)
      return next
    })

  const save = async () => {
    if (sending.current || !view || view.blockedReason) return
    sending.current = true
    setSaving(true)
    setActionError('')
    try {
      const { data, message } = await api.put(
        `/students/${studentId}/draft-schedule/mandatory-courses`,
        { term: result.term._id, courses: [...checked] },
      )
      setResult(data)
      setChecked(savedSelection(data))
      toast.success(message || 'Mandatory courses saved')
      onSaved?.(data)
      if (continueAfterSave.current) onNext?.()
    } catch (error) {
      const message = messageFor(error, 'Could not save the mandatory courses')
      setActionError(message)
      toast.error(message)
      // Show what the database now holds (for example, a status changed by someone else).
      if (!isUnreachable(error)) refresh()
    } finally {
      sending.current = false
      continueAfterSave.current = false
      setSaving(false)
    }
  }

  // Taking a saved course out is confirmed first, as the design rules ask.
  const requestSave = () => {
    if (view?.dropped.length) setConfirmOpen(true)
    else save()
  }

  if (loading && !result) {
    return (
      <div role="status" aria-label="Loading mandatory courses" className="space-y-3">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-48 w-full" />
      </div>
    )
  }

  if (error && !result) {
    return (
      <div role="alert">
        <EmptyState
          title="Could not load the mandatory courses"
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

  const { allowance, candidates, staleMandatory, canEdit } = result
  const editable = canEdit.allowed && !saving
  const unavailable = view.blockedReason ? notAvailable(view.blockedReason) : null
  // Card mode: save the changes if there are any, then move on; otherwise just move on.
  const willSave = view.dirty && !view.blockedReason
  const next = () => {
    if (!willSave) return onNext()
    continueAfterSave.current = true
    requestSave()
  }

  return (
    <section aria-label="Mandatory courses" className="space-y-5 rounded-xl border bg-card p-5">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 space-y-1">
          <h2 className="font-display text-lg">Mandatory courses</h2>
          <p className="text-sm text-muted-foreground">
            Failed and unattended courses are selected before any other course and use the
            student&apos;s credit hours first. When they use every allowed hour, other courses need
            approved extra hours.
          </p>
        </div>
        {/* Same place whatever the state; the note sits under the buttons. */}
        <div className="flex shrink-0 flex-col gap-2 sm:items-end">
          <div className="flex flex-wrap gap-2 sm:justify-end">
            {view.dirty && canEdit.allowed && (
              <Button
                variant="outline"
                disabled={saving}
                onClick={() => {
                  setChecked(savedSelection(result))
                  setActionError('')
                }}
              >
                Undo changes
              </Button>
            )}
            {!onNext && (
              <ActionButton
                unavailable={unavailable}
                noteId={noteId}
                onClick={requestSave}
                aria-busy={saving || undefined}
              >
                {saving ? 'Saving…' : 'Save mandatory courses'}
              </ActionButton>
            )}
          </div>
          {unavailable && !onNext && (
            <p id={noteId} className="text-sm text-muted-foreground sm:max-w-xs sm:text-right">
              {unavailable}
            </p>
          )}
        </div>
      </div>

      <div className="space-y-3">
        {allowance.allowance == null ? (
          <p className="text-sm">
            <span className="text-muted-foreground">Credit-hour allowance: </span>
            <span className="font-medium">{allowance.note ?? 'Not defined for this semester'}</span>
          </p>
        ) : (
          <>
            <HoursBar
              allowance={allowance.allowance}
              mandatory={view.mandatoryHours}
              other={result.usedOther}
            />
            <div className="flex flex-wrap gap-x-6 gap-y-2">
              <Legend tone="bg-primary" label="Mandatory" value={hoursText(view.mandatoryHours)} />
              <Legend
                tone="bg-course-3-foreground"
                label="Other courses"
                value={hoursText(result.usedOther)}
              />
              <Legend
                tone="bg-muted"
                label="Remaining"
                value={`${hoursText(view.remaining)} of ${allowance.allowance}`}
              />
            </div>
            {allowance.reduced && (
              <p className="text-sm text-muted-foreground">
                Reduced for probation (standard allowance {hoursText(allowance.standardAllowance)}
                ).
              </p>
            )}
            {!allowance.reduced && allowance.note && (
              <p className="text-sm text-muted-foreground">{allowance.note}</p>
            )}
          </>
        )}
      </div>

      {candidates.length === 0 && staleMandatory.length === 0 ? (
        <EmptyState
          title="No mandatory-course candidates"
          description="This student has no failed or unattended course to repeat this term."
        />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Course</TableHead>
              <TableHead className="w-24 text-right">Credit hours</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {candidates.map((candidate) => {
              const courseId = String(candidate.course._id)
              const inputId = `mandatory-${courseId}`
              const isChecked = checked.has(courseId)
              const noteId = `${inputId}-unavailable`
              return (
                <TableRow key={courseId}>
                  <TableCell className="align-top whitespace-normal">
                    <div className="flex items-start gap-3">
                      <RowCheckbox
                        id={inputId}
                        className="mt-1"
                        checked={isChecked}
                        disabled={!editable || !candidate.selectable}
                        unavailable={
                          candidate.selectable ? null : notAvailable(candidate.unavailableReason)
                        }
                        noteId={noteId}
                        onCheckedChange={(value) => toggle(courseId, value === true)}
                        aria-describedby={candidate.selectable ? undefined : noteId}
                      />
                      <div className="min-w-0 space-y-1.5">
                        <label htmlFor={inputId} className="block break-words">
                          <span className="font-mono text-sm font-medium">
                            {candidate.course.code}
                          </span>{' '}
                          <span className="text-sm">{candidate.course.name}</span>
                        </label>
                        <div className="flex flex-wrap gap-1.5">
                          {candidate.reasons.map((reason) => (
                            <StatusBadge key={reason} status={reason} />
                          ))}
                          {candidate.removalStatus === REQUEST_DECISION.PENDING && (
                            <StatusBadge label="Removal requested" tone="warning" />
                          )}
                        </div>
                        {!candidate.selectable && (
                          <p id={noteId} className="text-sm break-words text-muted-foreground">
                            {notAvailable(candidate.unavailableReason)}
                            {candidate.selected &&
                              ' It is still saved and is dropped on the next save.'}
                          </p>
                        )}
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="text-right align-top font-mono">
                    {candidate.course.creditHours}
                  </TableCell>
                </TableRow>
              )
            })}
            {staleMandatory
              .filter((entry) => !candidates.some((c) => c.course._id === entry.course._id))
              .map((entry) => (
                <TableRow key={String(entry.course._id)}>
                  <TableCell className="align-top whitespace-normal">
                    <div className="space-y-1.5 pl-7">
                      <p className="break-words">
                        <span className="font-mono text-sm font-medium">{entry.course.code}</span>{' '}
                        <span className="text-sm">{entry.course.name}</span>
                      </p>
                      <StatusBadge label="No longer mandatory" tone="neutral" />
                      <p className="text-sm break-words text-muted-foreground">
                        {entry.reason}. It is still saved and is dropped on the next save.
                      </p>
                    </div>
                  </TableCell>
                  <TableCell className="text-right align-top font-mono">
                    {entry.course.creditHours ?? '—'}
                  </TableCell>
                </TableRow>
              ))}
          </TableBody>
        </Table>
      )}

      {view.notes.length > 0 && (
        <ul className="space-y-1 rounded-lg bg-warning p-3 text-sm text-warning-foreground">
          {view.notes.map((note) => (
            <li key={note} className="break-words">
              {note}
            </li>
          ))}
        </ul>
      )}

      {actionError && (
        <p role="alert" className="rounded-lg bg-danger p-3 text-sm text-danger-foreground">
          {actionError}
        </p>
      )}

      {onNext && (
        <StepFooter
          next={{
            label: saving ? 'Saving…' : willSave ? 'Save and continue' : 'Next: Other courses',
            onClick: next,
            disabled: saving,
          }}
        />
      )}

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={(open) => {
          if (!open) continueAfterSave.current = false
          setConfirmOpen(open)
        }}
        title="Take courses out of the mandatory list?"
        description={`${view.dropped.join(', ')} will no longer be in this draft as mandatory courses. You can select them again later while the schedule is a draft.`}
        confirmLabel="Save mandatory courses"
        destructive
        onConfirm={save}
      />
    </section>
  )
}

// The selection saved in the draft (selectable courses only; others drop on save).
function savedSelection(data) {
  return new Set(
    data.candidates.filter((c) => c.selected && c.selectable).map((c) => String(c.course._id)),
  )
}

// Hours and notes for the current, unsaved selection. The server re-checks all of it.
function describe(result, checked) {
  const { allowance, candidates, staleMandatory, canEdit, usedOther } = result
  const limit = allowance.allowance
  const selectable = candidates.filter((c) => c.selectable)
  const mandatoryHours = selectable
    .filter((c) => checked.has(String(c.course._id)))
    .reduce((sum, c) => sum + c.course.creditHours, 0)
  const saved = savedSelection(result)
  const dropped = [
    ...candidates.filter((c) => c.selected && !checked.has(String(c.course._id))),
    ...staleMandatory.filter((entry) => !candidates.some((c) => c.course._id === entry.course._id)),
  ].map((c) => c.course.code)
  const dirty = !sameSet(saved, checked) || dropped.length > 0

  let blockedReason = null
  if (!canEdit.allowed) blockedReason = canEdit.reason
  else if (limit != null && mandatoryHours > limit) {
    blockedReason = `The selected courses need ${hoursText(mandatoryHours)} but the allowance is ${limit}. Remove ${hoursText(mandatoryHours - limit)}`
  } else if (limit != null && mandatoryHours + usedOther > limit) {
    blockedReason = `Remove ${hoursText(mandatoryHours + usedOther - limit)} of other courses first`
  } else if (!dirty) blockedReason = 'No changes to save'

  const notes = []
  const left = selectable.filter((c) => !checked.has(String(c.course._id)))
  if (left.length) {
    notes.push(
      `Mandatory but not selected: ${left.map((c) => c.course.code).join(', ')}. Courses left out need a removal request or extra hours.`,
    )
  }
  const candidateHours = selectable.reduce((sum, c) => sum + c.course.creditHours, 0)
  if (limit != null && candidateHours > limit) {
    notes.push(
      `The offered mandatory courses total ${hoursText(candidateHours)}, more than the ${limit}-hour allowance.`,
    )
  }
  if (limit != null && mandatoryHours + usedOther >= limit && mandatoryHours > 0) {
    notes.push('Every allowed hour is used. Any other course needs approved extra hours.')
  }

  return {
    mandatoryHours,
    remaining: limit == null ? null : Math.max(0, limit - mandatoryHours - usedOther),
    dirty,
    dropped,
    blockedReason,
    notes,
  }
}
