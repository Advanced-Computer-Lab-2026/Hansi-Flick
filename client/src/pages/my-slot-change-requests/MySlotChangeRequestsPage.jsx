import { useEffect, useMemo, useState } from 'react'
import { CalendarClock, CalendarX, Repeat } from 'lucide-react'
import { z } from 'zod'
import ConfirmDialog from '@/components/ConfirmDialog'
import EmptyState from '@/components/EmptyState'
import FormField from '@/components/form/FormField'
import FormSheet from '@/components/form/FormSheet'
import PageHeader from '@/components/PageHeader'
import StatusBadge from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import {
  DAY_LABELS,
  formatTimeRange,
  SLOT_CHANGE_STATUS,
  SLOT_CHANGE_STATUS_LABELS,
  SLOT_TYPE_LABELS,
  SLOT_TYPES,
} from '@/constants'
import api, { getErrorMessage } from '@/lib/api'
import { toast } from 'sonner'

const MAX_TIMER_DELAY = 2 ** 31 - 1

const requestSchema = z.object({
  slotId: z.string().min(1, 'Choose a slot'),
  preferenceNote: z.string().max(500, 'Keep the note under 500 characters'),
})

const statusTones = {
  [SLOT_CHANGE_STATUS.PENDING]: 'warning',
  [SLOT_CHANGE_STATUS.APPROVED]: 'success',
  [SLOT_CHANGE_STATUS.REJECTED]: 'danger',
  [SLOT_CHANGE_STATUS.WITHDRAWN]: 'neutral',
}

function slotLabel(slot) {
  if (!slot) return 'Not available'
  return (
    <>
      {SLOT_TYPE_LABELS[slot.slotType] ?? slot.slotType} {slot.groupNumber}
      {(slot.meetings ?? []).map((meeting, index) => (
        <span key={`${meeting.day}-${meeting.startTime}-${index}`}>
          {' · '}
          {DAY_LABELS[meeting.day] ?? meeting.day}{' '}
          <span className="font-mono">{formatTimeRange(meeting.startTime, meeting.endTime)}</span>
        </span>
      ))}
    </>
  )
}

function formatDate(value) {
  return value
    ? new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium' }).format(new Date(value))
    : 'Not available'
}

function RequestDetail({ label, children }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="text-sm">{children || 'None'}</span>
    </div>
  )
}

export default function MySlotChangeRequestsPage() {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [deadlinePassed, setDeadlinePassed] = useState(false)
  const [sheetOpen, setSheetOpen] = useState(false)
  const [withdrawing, setWithdrawing] = useState(null)

  useEffect(() => {
    let active = true
    api
      .get('/my-slot-change-requests')
      .then(({ data: result }) => {
        if (active) {
          setData(result)
          setDeadlinePassed(
            Boolean(
              result.term?.advisingDeadline &&
              Date.now() >= new Date(result.term.advisingDeadline).getTime(),
            ),
          )
        }
      })
      .catch((error) => {
        if (active) {
          toast.error(getErrorMessage(error, 'Could not load your slot-change requests'))
          setFailed(true)
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (!data?.term?.advisingDeadline || deadlinePassed) return
    const delay = new Date(data.term.advisingDeadline).getTime() - Date.now()
    // Browsers run a timer longer than 2^31 - 1 ms (about 24.8 days) immediately,
    // so a far-away deadline would show as passed. Reloading the page re-checks it.
    if (delay > MAX_TIMER_DELAY) return
    const timeout = setTimeout(() => setDeadlinePassed(true), Math.max(0, delay))
    return () => clearTimeout(timeout)
  }, [data?.term?.advisingDeadline, deadlinePassed])

  const slotOptions = useMemo(
    () =>
      (data?.schedule?.entries ?? []).flatMap((entry) => {
        const slots = entry.slots ?? []
        const options = slots.map((slot) => ({
          key: String(slot._id),
          courseId: entry.course._id,
          course: entry.course,
          slot,
        }))
        const tutorial = options.find(({ slot }) => slot.slotType === SLOT_TYPES.TUTORIAL)
        const lab = slots.find((slot) => slot.slotType === SLOT_TYPES.LAB)
        if (tutorial && lab)
          options.push({ ...tutorial, key: `${tutorial.key}-pair`, pairedSlot: lab })
        return options
      }),
    [data?.schedule],
  )

  const canSubmit = Boolean(data?.schedule && slotOptions.length && !deadlinePassed)

  async function submitRequest(values) {
    const selected = slotOptions.find((option) => option.key === values.slotId)
    if (!selected) throw new Error('Choose a slot from your current schedule')

    const { data: request } = await api.post('/my-slot-change-requests', {
      courseId: selected.courseId,
      slotType: selected.slot.slotType,
      currentSlotId: selected.slot._id,
      pairedCurrentSlotId: selected.pairedSlot?._id,
      preferenceNote: values.preferenceNote,
    })
    setData((current) => ({
      ...current,
      requests: [
        {
          ...request,
          course: selected.course,
          currentSlot: selected.slot,
          pairedCurrentSlot: selected.pairedSlot,
          replacementSlot: null,
        },
        ...current.requests,
      ],
    }))
  }

  async function withdrawRequest() {
    if (!withdrawing) return
    await api.patch(`/my-slot-change-requests/${withdrawing._id}/withdraw`)
    setData((current) => ({
      ...current,
      requests: current.requests.map((request) =>
        request._id === withdrawing._id
          ? { ...request, status: SLOT_CHANGE_STATUS.WITHDRAWN }
          : request,
      ),
    }))
  }

  const header = (
    <PageHeader
      title="My slot-change requests"
      meta={
        data?.term && (
          <>
            <span>{data.term.label}</span>
            <span>Advising deadline {formatDate(data.term.advisingDeadline)}</span>
          </>
        )
      }
      actions={
        <Button onClick={() => setSheetOpen(true)} disabled={!canSubmit || loading}>
          Submit a request
        </Button>
      }
    />
  )

  if (loading) {
    return (
      <>
        {header}
        <Skeleton className="h-48 w-full" />
        <Skeleton className="h-32 w-full" />
      </>
    )
  }

  if (failed || !data) {
    return (
      <>
        {header}
        <EmptyState
          title="Your requests couldn't be loaded"
          description="Check your connection and refresh the page."
        />
      </>
    )
  }

  return (
    <>
      {header}
      {!data.schedule && (
        <div className="rounded-xl border bg-card">
          <EmptyState
            icon={CalendarX}
            title="Schedule not ready for review"
            description="You can request a slot change after your schedule is ready for student review."
          />
        </div>
      )}
      {data.schedule && (
        <div className="rounded-xl border bg-card p-4">
          <div className="flex items-start gap-3">
            {deadlinePassed ? (
              <CalendarClock className="mt-0.5 size-5 text-warning-foreground" aria-hidden="true" />
            ) : (
              <Repeat className="mt-0.5 size-5 text-primary" aria-hidden="true" />
            )}
            <div className="flex flex-col gap-1">
              <h2 className="font-display text-lg font-semibold">
                {deadlinePassed ? 'Advising deadline passed' : 'Request a slot change'}
              </h2>
              <p className="text-sm text-muted-foreground">
                {deadlinePassed
                  ? 'New slot-change requests are closed for this term.'
                  : 'Choose a slot or a tutorial and lab pair for your advisor to review.'}
              </p>
            </div>
          </div>
        </div>
      )}

      <section className="flex flex-col gap-4">
        <div>
          <h2 className="font-display text-xl font-semibold">Request history</h2>
          <p className="text-sm text-muted-foreground">
            View each request status and any advisor or coordinator response.
          </p>
        </div>
        {data.requests.length === 0 ? (
          <div className="rounded-xl border bg-card">
            <EmptyState
              icon={Repeat}
              title="No slot-change requests"
              description="Requests you submit for this term will appear here."
              action={
                canSubmit ? (
                  <Button onClick={() => setSheetOpen(true)}>Submit a request</Button>
                ) : null
              }
            />
          </div>
        ) : (
          <ul className="flex flex-col gap-4">
            {data.requests.map((request) => (
              <li key={request._id} className="flex flex-col gap-4 rounded-xl border bg-card p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="font-display text-lg font-semibold">
                      <span className="font-mono">{request.course?.code}</span> ·{' '}
                      {request.pairedCurrentSlot
                        ? 'Tutorial and lab'
                        : SLOT_TYPE_LABELS[request.slotType]}
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      Submitted {formatDate(request.createdAt)}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <StatusBadge
                      status={request.status}
                      label={SLOT_CHANGE_STATUS_LABELS[request.status]}
                      tone={statusTones[request.status]}
                    />
                    {request.status === SLOT_CHANGE_STATUS.PENDING && (
                      <Button variant="outline" size="sm" onClick={() => setWithdrawing(request)}>
                        Withdraw
                      </Button>
                    )}
                  </div>
                </div>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <RequestDetail label="Current slot">
                    {slotLabel(request.currentSlot)}
                    {request.pairedCurrentSlot && <div>{slotLabel(request.pairedCurrentSlot)}</div>}
                  </RequestDetail>
                  <RequestDetail label="Replacement slot">
                    {slotLabel(request.replacementSlot)}
                    {request.pairedReplacementSlot && (
                      <div>{slotLabel(request.pairedReplacementSlot)}</div>
                    )}
                  </RequestDetail>
                  <RequestDetail label="Preference note">
                    {request.preferenceNote || 'None'}
                  </RequestDetail>
                  <RequestDetail label="Response">
                    {request.responseNote || 'No response yet'}
                  </RequestDetail>
                  {request.decidedBy && (
                    <RequestDetail label="Responded by">
                      {request.decidedBy.fullName} ({request.decidedBy.role})
                    </RequestDetail>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <FormSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        title="Submit a slot-change request"
        description="Select a slot or a tutorial and lab pair. You can include a preferred group or day."
        schema={requestSchema}
        defaultValues={{ slotId: slotOptions[0]?.key ?? '', preferenceNote: '' }}
        onSubmit={submitRequest}
        submitLabel="Submit request"
        successMessage="Slot-change request submitted"
      >
        {(form) => (
          <>
            <FormField form={form} name="slotId" label="Course and current slot">
              {(field) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger
                    id={field.id}
                    className="w-full"
                    aria-invalid={field['aria-invalid']}
                  >
                    <SelectValue placeholder="Choose a slot" />
                  </SelectTrigger>
                  <SelectContent>
                    {slotOptions.map((option) => (
                      <SelectItem key={option.key} value={option.key}>
                        <span className="font-mono">{option.course.code}</span> ·{' '}
                        {option.pairedSlot
                          ? `Tutorial ${option.slot.groupNumber} and lab ${option.pairedSlot.groupNumber}`
                          : `${SLOT_TYPE_LABELS[option.slot.slotType]} ${option.slot.groupNumber}`}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </FormField>
            <FormField
              form={form}
              name="preferenceNote"
              label="Preference note (optional)"
              description="Mention a preferred group or day, up to 500 characters."
            >
              {(field) => <Textarea rows={3} maxLength={500} {...field} />}
            </FormField>
          </>
        )}
      </FormSheet>

      <ConfirmDialog
        open={Boolean(withdrawing)}
        onOpenChange={(open) => {
          if (!open) setWithdrawing(null)
        }}
        title="Withdraw this slot-change request?"
        description="The request status will change to Withdrawn, and your advisor will be notified."
        confirmLabel="Withdraw request"
        destructive
        successMessage="Slot-change request withdrawn"
        onConfirm={withdrawRequest}
      />
    </>
  )
}
