import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { z } from 'zod'
import ConfirmDialog from '@/components/ConfirmDialog'
import FormDialog from '@/components/form/FormDialog'
import FormField from '@/components/form/FormField'
import PageHeader from '@/components/PageHeader'
import StatusBadge from '@/components/StatusBadge'
import StudentId from '@/components/StudentId'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { APPOINTMENT_STATUS } from '@/constants'
import api, { getErrorMessage } from '@/lib/api'
import { clearMeetingDraft, getMeetingDraft, setMeetingDraft } from '@/lib/meeting-return'
import MeetingGlance from './MeetingGlance'
import {
  cairoNow,
  formatSlot,
  hasStarted,
  statusBadgeProps,
  topicLabel,
} from './appointment-format'

// Owner: Goda (Sprint 3, feature 3); meeting page layout: Layal (MS3 feedback). One
// appointment as a full page, for the student and the Advisor. The Advisor sees the
// student at a glance with buttons to useful pages (left) and writes private notes and
// action items in place (right); "Mark as done" saves them and notifies the student.
// Students tick action items off; either side cancels a booked appointment with a reason.
// `onChange` receives the updated appointment; `onBack` returns to the list.

const MAX_ITEMS = 10

const cancelSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(1, 'Give a reason for cancelling')
    .max(500, 'Keep the reason under 500 characters'),
})

const notesSchema = z.object({
  notes: z
    .string()
    .trim()
    .min(1, 'Write your notes')
    .max(4000, 'Keep the notes under 4000 characters'),
  actionItems: z
    .array(z.string().trim().max(300, 'Keep each action item under 300 characters'))
    .max(MAX_ITEMS, `Add at most ${MAX_ITEMS} action items`),
})

function Section({ title, description, children }) {
  return (
    <section className="flex flex-col gap-3 rounded-xl border bg-card p-5">
      <div className="flex flex-col gap-1">
        <h2 className="font-display text-lg font-semibold">{title}</h2>
        {description && <p className="text-xs text-muted-foreground">{description}</p>}
      </div>
      {children}
    </section>
  )
}

// The Advisor's notes and action items, edited in place.
function NotesEditor({ appointment, started, onChange }) {
  const completed = appointment.status === APPOINTMENT_STATUS.COMPLETED
  const booked = appointment.status === APPOINTMENT_STATUS.BOOKED
  const saved = appointment.actionItems ?? []
  // One row per item; `done` shows whether the student has ticked it (read-only here).
  const toRows = () => saved.map((item) => ({ key: item._id, text: item.text, done: item.done }))
  // Unsaved notes survive a trip to another page (a "Go to" button) and back.
  const [notes, setNotes] = useState(
    () => getMeetingDraft(appointment._id)?.notes ?? appointment.notes ?? '',
  )
  const [items, setItems] = useState(() => getMeetingDraft(appointment._id)?.items ?? toRows())
  const [errors, setErrors] = useState({})
  const [saving, setSaving] = useState(null)
  const texts = items.map((item) => item.text.trim()).filter(Boolean)
  const dirty =
    notes !== (appointment.notes ?? '') ||
    texts.join('\n') !== saved.map((item) => item.text).join('\n')
  useEffect(() => {
    if (dirty) setMeetingDraft(appointment._id, { notes, items })
    else clearMeetingDraft(appointment._id)
  }, [appointment._id, dirty, notes, items])
  const setText = (key, text) =>
    setItems((rows) => rows.map((row) => (row.key === key ? { ...row, text } : row)))
  const addRow = () =>
    setItems((rows) => [...rows, { key: `new-${Date.now()}`, text: '', done: false }])
  const removeRow = (key) => setItems((rows) => rows.filter((row) => row.key !== key))
  const [removing, setRemoving] = useState(null) // the action item row to remove

  async function save(mode) {
    const parsed = notesSchema.safeParse({ notes, actionItems: texts })
    if (!parsed.success) {
      setErrors(
        Object.fromEntries(parsed.error.issues.map((issue) => [issue.path[0], issue.message])),
      )
      return
    }
    setErrors({})
    setSaving(mode)
    const body = {
      notes: parsed.data.notes,
      actionItems: parsed.data.actionItems,
    }
    try {
      const { data } =
        mode === 'complete'
          ? await api.post(`/appointments/${appointment._id}/complete`, body)
          : await api.put(`/appointments/${appointment._id}/notes`, body)
      clearMeetingDraft(appointment._id)
      onChange(data)
      toast.success(mode === 'complete' ? 'Meeting marked as done' : 'Notes saved')
    } catch (error) {
      toast.error(getErrorMessage(error, 'Could not save the notes'))
    } finally {
      setSaving(null)
    }
  }

  return (
    <Section
      title="Meeting notes"
      description="Your notes are private. The student sees the action items once the meeting is marked as done."
    >
      <div className="flex flex-col gap-2">
        <Label htmlFor="meeting-notes">Private notes</Label>
        <Textarea
          id="meeting-notes"
          rows={8}
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          aria-invalid={Boolean(errors.notes)}
        />
        {errors.notes && <p className="text-sm text-destructive">{errors.notes}</p>}
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">Action items for the student</legend>
        <p className="text-xs text-muted-foreground">
          A checklist the student ticks off after the meeting. Done or Not done shows their
          progress.
        </p>
        {items.length === 0 && <p className="text-sm text-muted-foreground">No action items yet</p>}
        <ul className="flex flex-col gap-2">
          {items.map((item, index) => (
            <li key={item.key} className="flex items-center gap-2">
              {/* Only the student ticks items; here it just shows their progress. */}
              <StatusBadge
                label={item.done ? 'Done' : 'Not done'}
                tone={item.done ? 'success' : 'neutral'}
              />
              <Input
                value={item.text}
                onChange={(event) => setText(item.key, event.target.value)}
                placeholder="e.g. Book an extra-hours request"
                aria-label={`Action item ${index + 1}`}
                maxLength={300}
                className={item.done ? 'text-muted-foreground line-through' : undefined}
              />
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setRemoving(item)}
                aria-label={`Remove action item ${index + 1}`}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
        <Button
          variant="outline"
          size="sm"
          className="self-start"
          onClick={addRow}
          disabled={items.length >= MAX_ITEMS}
        >
          Add item
        </Button>
        {errors.actionItems && <p className="text-sm text-destructive">{errors.actionItems}</p>}
        <ConfirmDialog
          open={Boolean(removing)}
          onOpenChange={(next) => !next && setRemoving(null)}
          title="Remove this action item?"
          description={
            removing &&
            `"${removing.text.trim() || 'Empty item'}" is taken out of the list. It's only removed for good when you save the notes.`
          }
          confirmLabel="Remove"
          destructive
          successMessage="Action item removed"
          onConfirm={() => removeRow(removing.key)}
        />
      </fieldset>
      <div className="flex flex-wrap items-center justify-end gap-2">
        {booked && !started && (
          <p className="mr-auto text-xs text-muted-foreground">
            You can mark it as done once the meeting has started.
          </p>
        )}
        <Button variant="outline" disabled={!dirty || Boolean(saving)} onClick={() => save('edit')}>
          {saving === 'edit' ? 'Saving…' : 'Save notes'}
        </Button>
        {booked && (
          <Button disabled={!started || Boolean(saving)} onClick={() => save('complete')}>
            {saving === 'complete' ? 'Saving…' : 'Save and mark as done'}
          </Button>
        )}
      </div>
      {completed && (
        <p className="text-xs text-muted-foreground">
          The student is notified only if the action items change; items you keep stay ticked.
        </p>
      )}
    </Section>
  )
}

export default function AppointmentDetails({ appointment, isAdvisor, onBack, onChange }) {
  const [cancelOpen, setCancelOpen] = useState(false)
  const [savingItem, setSavingItem] = useState(null)
  const now = cairoNow()

  const booked = appointment.status === APPOINTMENT_STATUS.BOOKED
  const completed = appointment.status === APPOINTMENT_STATUS.COMPLETED
  const cancelled = appointment.status === APPOINTMENT_STATUS.CANCELLED
  const started = hasStarted(appointment, now)

  async function toggleItem(item, done) {
    setSavingItem(item._id)
    try {
      const { data } = await api.patch(
        `/appointments/${appointment._id}/action-items/${item._id}`,
        { done },
      )
      onChange(data)
      toast.success(done ? 'Marked as done' : 'Marked as not done')
    } catch (error) {
      toast.error(getErrorMessage(error, 'Could not update the action item'))
    } finally {
      setSavingItem(null)
    }
  }

  const studentNote = (
    <Section title={isAdvisor ? "Student's note" : 'Your note'}>
      <p className="text-sm whitespace-pre-line">
        {appointment.studentNote || <span className="text-muted-foreground">None</span>}
      </p>
      {cancelled && (
        <div className="flex flex-col gap-1">
          <p className="text-xs text-muted-foreground">Cancellation reason</p>
          <p className="text-sm">{appointment.cancelReason}</p>
        </div>
      )}
    </Section>
  )

  const actionItems = !isAdvisor && completed && (
    <Section title="Action items" description="Tick them off as you finish them.">
      {appointment.actionItems?.length ? (
        <ul className="flex flex-col gap-2.5">
          {appointment.actionItems.map((item) => (
            <li key={item._id} className="flex items-start gap-2.5 text-sm">
              <Checkbox
                id={`item-${item._id}`}
                checked={item.done}
                disabled={savingItem === item._id}
                onCheckedChange={(checked) => toggleItem(item, checked === true)}
                aria-label={item.text}
              />
              <label
                htmlFor={`item-${item._id}`}
                className={item.done ? 'text-muted-foreground line-through' : ''}
              >
                {item.text}
              </label>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">No action items</p>
      )}
    </Section>
  )

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={topicLabel(appointment.topic)}
        breadcrumbs={[{ label: 'Advising appointments', to: '/appointments' }]}
        meta={
          <>
            <StatusBadge {...statusBadgeProps(appointment.status)} />
            {isAdvisor ? (
              <span className="flex items-center gap-2">
                <Link
                  to={`/students/${appointment.student?._id}`}
                  className="text-primary underline-offset-4 hover:underline"
                >
                  {appointment.student?.fullName}
                </Link>
                <StudentId studentId={appointment.student?.studentId} />
              </span>
            ) : (
              <span>With {appointment.advisor?.fullName}</span>
            )}
            <span>{formatSlot(appointment)}</span>
            <span>
              Office <span className="font-mono">{appointment.office}</span>
            </span>
            <span className="font-mono">{appointment.reference}</span>
          </>
        }
        actions={
          <>
            <Button variant="outline" onClick={onBack}>
              Back to appointments
            </Button>
            {booked && (
              <Button
                variant="outline"
                onClick={() => setCancelOpen(true)}
                disabled={started}
                title={started ? "It has already started, so it can't be cancelled" : undefined}
              >
                Cancel appointment
              </Button>
            )}
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-3">
        {isAdvisor && !cancelled && (
          <div className="lg:col-span-1">
            <MeetingGlance studentId={appointment.student?._id} appointmentId={appointment._id} />
          </div>
        )}
        <div
          className={
            isAdvisor && !cancelled
              ? 'flex flex-col gap-6 lg:col-span-2'
              : 'flex flex-col gap-6 lg:col-span-3'
          }
        >
          {studentNote}
          {isAdvisor && !cancelled && (
            <NotesEditor
              key={`${appointment._id}:${appointment.updatedAt ?? ''}`}
              appointment={appointment}
              started={started}
              onChange={onChange}
            />
          )}
          {actionItems}
        </div>
      </div>

      <section className="flex flex-col gap-2">
        <h2 className="text-sm font-semibold">History</h2>
        <ol className="flex flex-col gap-1 text-sm">
          {(appointment.history ?? []).map((entry, index) => (
            <li key={index} className="flex flex-wrap gap-x-2 text-muted-foreground">
              <span className="text-foreground">{statusBadgeProps(entry.status).label}</span>
              <span>by {entry.by?.fullName ?? 'the system'}</span>
              <span>
                {new Intl.DateTimeFormat('en-GB', {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                }).format(new Date(entry.at))}
              </span>
            </li>
          ))}
        </ol>
      </section>

      <FormDialog
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        title="Cancel this appointment?"
        description={`${formatSlot(appointment)}. ${isAdvisor ? 'The student' : 'Your advisor'} is notified with your reason, and the time becomes free again.`}
        schema={cancelSchema}
        defaultValues={{ reason: '' }}
        submitLabel="Cancel appointment"
        successMessage="Appointment cancelled"
        onSubmit={async (values) => {
          const { data } = await api.post(`/appointments/${appointment._id}/cancel`, values)
          onChange(data)
        }}
      >
        {(form) => (
          <FormField form={form} name="reason" label="Reason">
            {(field) => <Textarea rows={3} {...field} />}
          </FormField>
        )}
      </FormDialog>
    </div>
  )
}
