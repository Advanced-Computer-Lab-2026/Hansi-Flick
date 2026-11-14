import { useEffect, useState } from 'react'
import { useWatch } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import ConfirmDialog from '@/components/ConfirmDialog'
import EmptyState from '@/components/EmptyState'
import StatusBadge from '@/components/StatusBadge'
import FormField from '@/components/form/FormField'
import FormSheet from '@/components/form/FormSheet'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  COURSE_TYPES,
  COURSE_TYPE_LABELS,
  EXTRA_HOURS_DECISION,
  EXTRA_HOURS_DECISION_LABELS,
  EXTRA_HOUR_PRICES,
  SEASON_LABELS,
} from '@/constants'
import api, { getErrorMessage } from '@/lib/api'

// Owner: Mohy (req 60). Add the bachelor project to an eligible advising student's
// draft schedule, choose Winter or Spring, and pick up to 4 courses with it (at most
// 2 core and 2 humanities). The courses become an extra-hours request for approval.
// Every rule is checked on the server; the form only mirrors the limits.

const TYPES = [COURSE_TYPES.CORE, COURSE_TYPES.HUMA]
const DECISION_TONES = {
  [EXTRA_HOURS_DECISION.PENDING]: 'warning',
  [EXTRA_HOURS_DECISION.APPROVED]: 'success',
  [EXTRA_HOURS_DECISION.REJECTED]: 'danger',
  [EXTRA_HOURS_DECISION.WITHDRAWN]: 'neutral',
}
// "Why it isn't allowed" text shown before any click, kept apart from real feedback
// (toasts and dialogs) by its muted help-text style.
const notAvailable = (reason) =>
  `Not available: ${reason.charAt(0).toLowerCase()}${reason.slice(1)}${/[.!?]$/.test(reason) ? '' : '.'}`
const lockedBy = (request) =>
  `request ${request.reference} is ${EXTRA_HOURS_DECISION_LABELS[request.decision].toLowerCase()}`
// No response from the server at all (offline, or the dev proxy can't reach the API,
// which answers 5xx with no message): say so instead of the generic fallback. Real
// error responses keep the server's own message.
const OFFLINE_MESSAGE = "Can't reach the server. Check your connection and try again."
const isUnreachable = (error) =>
  error?.code !== 'ERR_CANCELED' &&
  (!error?.response ||
    (error.response.status >= 500 && typeof error.response.data?.message !== 'string'))
// Shared form and dialog code reads error.response.data.message, so carry it there.
const withOfflineMessage = (error) =>
  isUnreachable(error)
    ? Object.assign(new Error(OFFLINE_MESSAGE, { cause: error }), {
        response: { data: { message: OFFLINE_MESSAGE } },
      })
    : error
const egp = (amount) => `EGP ${amount.toLocaleString('en-US')}`
const countByType = (ids, courses) =>
  Object.fromEntries(
    TYPES.map((type) => [
      type,
      ids.filter((id) => courses.find((course) => course._id === id)?.courseType === type).length,
    ]),
  )

// Remount on a new student or term so the previous student's state never shows.
export default function BachelorProject({ studentId, termId }) {
  return (
    <Project key={`${studentId}:${termId ?? 'current'}`} studentId={studentId} termId={termId} />
  )
}

function Project({ studentId, termId }) {
  const [state, setState] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [reload, setReload] = useState(0)
  const [editing, setEditing] = useState(false)
  const [removing, setRemoving] = useState(false)
  const params = termId ? { term: termId } : undefined

  useEffect(() => {
    const controller = new AbortController()
    api
      .get(`/students/${studentId}/bachelor-project`, {
        signal: controller.signal,
        params: termId ? { term: termId } : undefined,
      })
      .then(({ data }) => {
        if (!controller.signal.aborted) setState(data)
      })
      .catch((error) => {
        if (controller.signal.aborted) return
        const message = getErrorMessage(
          withOfflineMessage(error),
          'Could not load the bachelor project',
        )
        setError(message)
        toast.error(message)
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [studentId, termId, reload])

  const refresh = () => {
    setError('')
    setLoading(true)
    setReload((value) => value + 1)
  }

  const save = async (values) => {
    try {
      const { data, message } = await api.post(`/students/${studentId}/bachelor-project`, values, {
        params,
      })
      setState(data)
      toast.success(message)
    } catch (error) {
      // The form shows errors inline; an unreachable server also gets a toast.
      if (isUnreachable(error)) toast.error(OFFLINE_MESSAGE)
      throw withOfflineMessage(error)
    }
  }

  // ConfirmDialog toasts the message itself.
  const remove = async () => {
    try {
      const { data } = await api.delete(`/students/${studentId}/bachelor-project`, { params })
      setState(data)
    } catch (error) {
      throw withOfflineMessage(error)
    }
  }

  if (loading) {
    return (
      <div role="status" aria-label="Loading bachelor project" className="space-y-3">
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-48 w-full" />
      </div>
    )
  }
  if (error) {
    return (
      <div role="alert">
        <EmptyState
          title="Could not load the bachelor project"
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

  const { term, schedule, bachelorProject, eligibility, extraHoursRequest, canEdit } = state
  const locked = state.coursesLocked
  // Before any click: why each action is unavailable (the server enforces the same rules).
  const editUnavailable = canEdit ? null : notAvailable(state.blockedReason)
  const removeUnavailable =
    editUnavailable ??
    (locked ? notAvailable(`The project is locked because ${lockedBy(extraHoursRequest)}`) : null)
  const noteId = `bachelor-project-unavailable-${studentId}`
  const note = editUnavailable ?? (bachelorProject ? removeUnavailable : null)
  // Remove is always shown, in the same place, so the bar never shifts; with no project
  // there is nothing to remove.
  const removeDisabled = bachelorProject
    ? removeUnavailable
    : notAvailable('There is no bachelor project to remove')

  return (
    <section className="space-y-5" aria-label="Bachelor project">
      <div className="space-y-2">
        <h2 className="font-display text-xl font-semibold">Bachelor project</h2>
        <p className="flex min-h-6 flex-wrap items-center gap-x-1 text-sm text-muted-foreground">
          {SEASON_LABELS[term.season]} {term.academicYear} schedule
          {schedule && (
            <>
              {' · '}
              <StatusBadge status={schedule.status} />
            </>
          )}
        </p>
        <p className="max-w-2xl text-sm text-muted-foreground">
          Up to {state.limits.total} courses can be taken with the project: at most{' '}
          {state.limits.core} core and {state.limits.huma} humanities (German, Seminar, Introduction
          to Management, Project Management). They count as extra hours and need approval and
          payment.
        </p>
      </div>

      {/* One action bar, same place, order and size in every state and width. Everything
          that comes and goes sits below it, and the note line keeps its space when empty. */}
      <div
        role="group"
        aria-label="Bachelor project actions"
        data-testid="bachelor-project-actions"
        className="space-y-2 rounded-xl border bg-card p-4"
      >
        <div className="flex flex-wrap gap-2">
          <ActionButton
            className="w-44"
            unavailable={editUnavailable}
            noteId={noteId}
            onClick={() => setEditing(true)}
          >
            {bachelorProject ? 'Edit project' : 'Add bachelor project'}
          </ActionButton>
          <ActionButton
            className="w-28"
            variant="outline"
            unavailable={removeDisabled}
            noteId={noteId}
            onClick={() => setRemoving(true)}
          >
            Remove
          </ActionButton>
        </div>
        <p id={noteId} className="min-h-12 text-xs text-muted-foreground sm:min-h-8 lg:min-h-4">
          {note}
        </p>
      </div>

      <dl className="grid gap-4 rounded-xl border bg-card p-5 sm:grid-cols-3">
        <Detail label="Eligibility">
          <EligibilityBadge eligibility={eligibility} />
          {eligibility.reasons.length > 0 && (
            <ul className="mt-2 space-y-1 text-sm text-muted-foreground">
              {eligibility.reasons.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          )}
          {eligibility.failedCount > 0 && eligibility.reasons.length === 0 && (
            <p className="mt-2 text-sm text-muted-foreground">
              {eligibility.failedCount} failed semester 1–6{' '}
              {eligibility.failedCount === 1 ? 'course' : 'courses'} (at most{' '}
              {eligibility.maxFailedCourses} allowed)
            </p>
          )}
        </Detail>
        <Detail label="Season">
          {bachelorProject ? SEASON_LABELS[bachelorProject.season] : 'Not added'}
        </Detail>
        <Detail label="Probation">
          {state.probation === null ? 'Unknown (GPA missing)' : state.probation ? 'Yes' : 'No'}
          {state.probation !== false && (
            <p className="mt-1 text-xs font-normal text-muted-foreground">
              {notAvailable(
                "Students on probation (or with no GPA) can't take extra courses with the project",
              )}
            </p>
          )}
        </Detail>
      </dl>

      <ExtraHoursRequest request={extraHoursRequest} />

      <ProjectForm open={editing} onOpenChange={setEditing} state={state} onSubmit={save} />
      <ConfirmDialog
        open={removing}
        onOpenChange={setRemoving}
        title="Remove the bachelor project?"
        description={`The project is removed from the student's ${SEASON_LABELS[term.season]} ${term.academicYear} draft schedule. Any finished extra-hours request stays in its history.`}
        confirmLabel="Remove project"
        destructive
        successMessage="Bachelor project removed"
        onConfirm={remove}
      />
    </section>
  )
}

// A disabled button can't be hovered or focused, so a focusable wrapper carries the
// tooltip; the same text is in the inline note the button points to.
function ActionButton({ unavailable, noteId, ...props }) {
  if (!unavailable) return <Button {...props} />
  return <UnavailableButton unavailable={unavailable} noteId={noteId} {...props} />
}

// Radix won't open on focus right after a pointer press, so every focus and every
// pointer enter opens it explicitly, and leaving closes it. One shared open state:
// Radix still closes it on blur, click and Escape, and its own "open" is a no-op.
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

function Detail({ label, children }) {
  return (
    <div className="space-y-1">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium">{children}</dd>
    </div>
  )
}

function EligibilityBadge({ eligibility }) {
  if (eligibility.status === 'eligible') return <StatusBadge label="Eligible" tone="success" />
  if (eligibility.status === 'notEligible')
    return <StatusBadge label="Not eligible" tone="danger" />
  return <StatusBadge label="Cannot be determined" tone="neutral" />
}

function ExtraHoursRequest({ request }) {
  if (!request) {
    return (
      <div className="rounded-xl border bg-card">
        <EmptyState
          title="No courses with the project"
          description="Courses added with the bachelor project appear here as an extra-hours request."
        />
      </div>
    )
  }
  return (
    <div className="space-y-3 rounded-xl border bg-card p-5">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="font-display font-semibold">Extra-hours request</h3>
        <span className="font-mono text-sm">{request.reference}</span>
        <StatusBadge
          label={EXTRA_HOURS_DECISION_LABELS[request.decision]}
          tone={DECISION_TONES[request.decision]}
        />
      </div>
      <ul className="divide-y">
        {request.items.map((item) => (
          <li key={item.course._id} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
            <span>
              <span className="font-mono">{item.course.code}</span> {item.course.name}
              {item.course.courseType && (
                <span className="text-muted-foreground">
                  {' · '}
                  {COURSE_TYPE_LABELS[item.course.courseType]}
                </span>
              )}
            </span>
            <span className="text-muted-foreground">
              {item.creditHours} h · {item.isRepeat ? 'Repeat' : 'New'} · {egp(item.subtotal)}
            </span>
          </li>
        ))}
      </ul>
      <p className="text-sm font-medium">
        {request.totalHours} extra hours · {egp(request.totalAmount)}
      </p>
    </div>
  )
}

function ProjectForm({ open, onOpenChange, state, onSubmit }) {
  const { availableCourses, limits, seasons, bachelorProject, extraHoursRequest } = state
  const locked = state.coursesLocked
  // A locked request's courses stay selected; they may not be on the picker any more.
  const lockedCourses = locked ? extraHoursRequest.items.map((item) => item.course) : []
  const courses = locked ? lockedCourses : availableCourses
  const defaultCourses = locked ? lockedCourses.map((course) => course._id) : []

  const schema = z
    .object({
      season: z.enum(seasons, { message: 'Choose Winter or Spring' }),
      courses: z.array(z.string()).max(limits.total, `At most ${limits.total} courses`),
    })
    .superRefine((values, ctx) => {
      const counts = countByType(values.courses, courses)
      for (const type of TYPES) {
        if (counts[type] > limits[type]) {
          ctx.addIssue({
            code: 'custom',
            path: ['courses'],
            message: `At most ${limits[type]} ${COURSE_TYPE_LABELS[type].toLowerCase()} courses`,
          })
        }
      }
    })

  return (
    <FormSheet
      open={open}
      onOpenChange={onOpenChange}
      title={bachelorProject ? 'Edit bachelor project' : 'Add bachelor project'}
      description="Choose the term and any courses taken with the project."
      schema={schema}
      defaultValues={{ season: bachelorProject?.season ?? '', courses: defaultCourses }}
      submitLabel={bachelorProject ? 'Save changes' : 'Add project'}
      onSubmit={onSubmit}
    >
      {(form) => (
        <>
          <FormField form={form} name="season" label="Season">
            {({ onChange, value, ...field }) => (
              <Select value={value} onValueChange={onChange}>
                <SelectTrigger {...field} className="w-full">
                  <SelectValue placeholder="Winter or Spring" />
                </SelectTrigger>
                <SelectContent>
                  {seasons.map((season) => (
                    <SelectItem key={season} value={season}>
                      {SEASON_LABELS[season]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </FormField>
          <FormField
            form={form}
            name="courses"
            label="Courses with the project (optional)"
            description={
              locked
                ? `${notAvailable(`Courses are locked because ${lockedBy(extraHoursRequest)}`)} Only the term can change.`
                : state.probation !== false
                  ? notAvailable(
                      "Students on probation (or with no GPA) can't take extra courses with the project",
                    )
                  : `Repeated courses cost ${egp(EXTRA_HOUR_PRICES.REPEATED_COURSE)} per hour, new courses ${egp(EXTRA_HOUR_PRICES.NEW_COURSE)}.`
            }
          >
            {(field) => (
              <CoursePicker
                {...field}
                courses={courses}
                limits={limits}
                disabled={locked || state.probation !== false}
              />
            )}
          </FormField>
          <PricePreview
            control={form.control}
            courses={courses}
            savedItems={locked ? extraHoursRequest.items : null}
          />
        </>
      )}
    </FormSheet>
  )
}

// Mirrors the server's pricing (extra-hours-request model): hours × EGP 1,000 for a
// repeat, EGP 800 for a new course. A locked request shows its saved figures.
const priceOf = ({ creditHours, isRepeat }) => {
  const pricePerHour = isRepeat ? EXTRA_HOUR_PRICES.REPEATED_COURSE : EXTRA_HOUR_PRICES.NEW_COURSE
  return { creditHours, isRepeat, pricePerHour, subtotal: creditHours * pricePerHour }
}

function PricePreview({ control, courses, savedItems }) {
  const selected = useWatch({ control, name: 'courses' }) ?? []
  const items = savedItems
    ? savedItems.map((item) =>
        item.pricePerHour != null && item.subtotal != null ? item : { ...item, ...priceOf(item) },
      )
    : selected
        .map((id) => courses.find((course) => course._id === id))
        .filter(Boolean)
        .map((course) => ({ course, ...priceOf(course) }))
  const totalHours = items.reduce((sum, item) => sum + item.creditHours, 0)
  const totalAmount = items.reduce((sum, item) => sum + item.subtotal, 0)

  return (
    <div className="space-y-2 rounded-lg border p-4" aria-live="polite">
      <p className="font-display text-sm font-semibold">Extra-hours cost</p>
      {items.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          No courses selected. The project alone adds no extra hours.
        </p>
      ) : (
        <>
          <ul className="divide-y text-sm">
            {items.map((item) => (
              <li key={item.course._id} className="flex flex-wrap justify-between gap-x-3 py-1.5">
                <span>
                  <span className="font-mono">{item.course.code}</span>
                  <span className="text-muted-foreground">
                    {' '}
                    · {item.isRepeat ? 'Repeat' : 'New'}
                  </span>
                </span>
                <span className="tabular-nums">
                  {item.creditHours} h × {egp(item.pricePerHour)} = {egp(item.subtotal)}
                </span>
              </li>
            ))}
          </ul>
          <p className="flex flex-wrap justify-between gap-x-3 border-t pt-2 text-sm font-medium tabular-nums">
            <span>Total: {totalHours} extra hours</span>
            <span>{egp(totalAmount)}</span>
          </p>
        </>
      )}
    </div>
  )
}

function CoursePicker({ id, value, onChange, courses, limits, disabled, ...aria }) {
  const counts = countByType(value, courses)
  const toggle = (courseId, checked) =>
    onChange(checked ? [...value, courseId] : value.filter((selected) => selected !== courseId))

  if (!courses.length) {
    return (
      <p className="text-sm text-muted-foreground">No core or humanities courses left to take.</p>
    )
  }
  return (
    <div id={id} role="group" {...aria} className="space-y-4">
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {value.length} of {limits.total} selected · Core {counts.core} of {limits.core} · Humanities{' '}
        {counts.huma} of {limits.huma}
      </p>
      {TYPES.map((type) => {
        const ofType = courses.filter((course) => course.courseType === type)
        if (!ofType.length) return null
        return (
          <fieldset key={type} className="space-y-2">
            <legend className="font-display text-sm font-semibold">
              {COURSE_TYPE_LABELS[type]}
            </legend>
            {ofType.map((course) => {
              const checked = value.includes(course._id)
              const full = value.length >= limits.total || counts[type] >= limits[type]
              const boxId = `${id}-${course._id}`
              return (
                <div key={course._id} className="flex items-start gap-3">
                  <Checkbox
                    id={boxId}
                    checked={checked}
                    disabled={disabled || (!checked && full)}
                    onCheckedChange={(next) => toggle(course._id, next === true)}
                  />
                  <Label htmlFor={boxId} className="flex flex-wrap gap-x-2 font-normal">
                    <span className="font-mono">{course.code}</span>
                    <span>{course.name}</span>
                    <span className="text-muted-foreground">
                      {course.creditHours} h{course.isRepeat ? ' · Repeat' : ''}
                    </span>
                  </Label>
                </div>
              )
            })}
          </fieldset>
        )
      })}
    </div>
  )
}
