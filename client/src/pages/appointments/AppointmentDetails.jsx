import { useState } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { z } from 'zod'
import FormDialog from '@/components/form/FormDialog'
import FormField from '@/components/form/FormField'
import StatusBadge from '@/components/StatusBadge'
import StudentId from '@/components/StudentId'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Textarea } from '@/components/ui/textarea'
import { APPOINTMENT_STATUS } from '@/constants'
import api, { getErrorMessage } from '@/lib/api'
import {
  cairoNow,
  formatSlot,
  hasStarted,
  statusBadgeProps,
  topicLabel,
} from './appointment-format'

// Owner: Goda (Sprint 3, feature 3). One appointment in a side sheet, for the student
// and the Advisor. Students tick action items off; either side cancels a booked
// appointment with a reason; the Advisor adds notes and action items once the day
// of the meeting has come. `onChange` receives the updated appointment.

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
    .min(1, 'Write what you discussed')
    .max(4000, 'Keep the notes under 4000 characters'),
  actionItems: z
    .string()
    .max(3000, 'Keep the action items shorter')
    .refine((text) => text.split('\n').filter((line) => line.trim()).length <= 10, {
      message: 'Add at most 10 action items',
    }),
})

function Field({ label, children, wide }) {
  return (
    <div className={wide ? 'flex flex-col gap-1 sm:col-span-2' : 'flex flex-col gap-1'}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  )
}

export default function AppointmentDetails({ appointment, isAdvisor, onClose, onChange }) {
  const [cancelOpen, setCancelOpen] = useState(false)
  const [notesOpen, setNotesOpen] = useState(false)
  const [savingItem, setSavingItem] = useState(null)
  const open = Boolean(appointment)
  const now = cairoNow()

  const booked = appointment?.status === APPOINTMENT_STATUS.BOOKED
  const completed = appointment?.status === APPOINTMENT_STATUS.COMPLETED
  const started = appointment ? hasStarted(appointment, now) : false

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

  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent className="flex w-full flex-col gap-0 overflow-y-auto sm:max-w-lg">
        {appointment && (
          <>
            <SheetHeader className="border-b p-6">
              <SheetTitle className="font-display text-2xl">
                {topicLabel(appointment.topic)}
              </SheetTitle>
              <SheetDescription>
                <span className="font-mono">{appointment.reference}</span> ·{' '}
                {formatSlot(appointment)}
              </SheetDescription>
            </SheetHeader>

            <div className="flex flex-1 flex-col gap-6 p-6">
              <dl className="grid gap-4 sm:grid-cols-2">
                <Field label="Status">
                  <StatusBadge {...statusBadgeProps(appointment.status)} />
                </Field>
                <Field label="Office">
                  <span className="font-mono">{appointment.office}</span>
                </Field>
                {isAdvisor ? (
                  <Field label="Student">
                    <Link
                      to={`/students/${appointment.student?._id}`}
                      className="text-primary underline-offset-4 hover:underline"
                    >
                      {appointment.student?.fullName}
                    </Link>
                    <StudentId studentId={appointment.student?.studentId} />
                  </Field>
                ) : (
                  <Field label="Advisor">{appointment.advisor?.fullName}</Field>
                )}
                <Field label="Time">{formatSlot(appointment)}</Field>
                <Field label="Student's note" wide>
                  <span className="whitespace-pre-line">{appointment.studentNote || 'None'}</span>
                </Field>
                {appointment.status === APPOINTMENT_STATUS.CANCELLED && (
                  <Field label="Cancellation reason" wide>
                    {appointment.cancelReason}
                  </Field>
                )}
              </dl>

              {appointment.status === APPOINTMENT_STATUS.COMPLETED && (
                <section className="flex flex-col gap-3">
                  <h3 className="font-display text-lg font-semibold">Meeting notes</h3>
                  <p className="text-sm whitespace-pre-line">{appointment.notes}</p>
                  <h3 className="font-display text-lg font-semibold">Action items</h3>
                  {appointment.actionItems?.length ? (
                    <ul className="flex flex-col gap-2.5">
                      {appointment.actionItems.map((item) => (
                        <li key={item._id} className="flex items-start gap-2.5 text-sm">
                          <Checkbox
                            id={`item-${item._id}`}
                            checked={item.done}
                            disabled={isAdvisor || savingItem === item._id}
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
                  {isAdvisor && (
                    <>
                      <p className="text-xs text-muted-foreground">
                        The student ticks items off as they finish them.
                      </p>
                      <Button
                        variant="outline"
                        className="self-start"
                        onClick={() => setNotesOpen(true)}
                      >
                        Edit notes
                      </Button>
                    </>
                  )}
                </section>
              )}

              <section className="flex flex-col gap-2">
                <h3 className="font-display text-lg font-semibold">History</h3>
                <ol className="flex flex-col gap-1.5 text-sm">
                  {(appointment.history ?? []).map((entry, index) => (
                    <li key={index} className="flex flex-wrap gap-x-2 text-muted-foreground">
                      <span className="text-foreground">
                        {statusBadgeProps(entry.status).label}
                      </span>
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
            </div>

            {booked && (
              <SheetFooter className="flex-col items-stretch gap-2 border-t p-6">
                {isAdvisor && (
                  <>
                    <Button onClick={() => setNotesOpen(true)} disabled={!started}>
                      Add meeting notes
                    </Button>
                    {!started && (
                      <p className="text-xs text-muted-foreground">
                        You can add notes once the meeting has started.
                      </p>
                    )}
                  </>
                )}
                <Button variant="outline" onClick={() => setCancelOpen(true)} disabled={started}>
                  Cancel appointment
                </Button>
                {started && (
                  <p className="text-xs text-muted-foreground">
                    This appointment has already started, so it can't be cancelled.
                  </p>
                )}
              </SheetFooter>
            )}
          </>
        )}
      </SheetContent>

      <FormDialog
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        title="Cancel this appointment?"
        description={
          appointment &&
          `${formatSlot(appointment)}. ${isAdvisor ? 'The student' : 'Your advisor'} is notified with your reason, and the time becomes free again.`
        }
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

      <FormDialog
        open={notesOpen}
        onOpenChange={setNotesOpen}
        title={completed ? 'Edit meeting notes' : 'Meeting notes'}
        description={
          completed
            ? 'The student is notified. Action items you keep unchanged stay ticked.'
            : 'The student sees these notes and can tick the action items off.'
        }
        schema={notesSchema}
        defaultValues={
          completed
            ? {
                notes: appointment.notes ?? '',
                actionItems: (appointment.actionItems ?? []).map((item) => item.text).join('\n'),
              }
            : { notes: '', actionItems: '' }
        }
        submitLabel={completed ? 'Save changes' : 'Save and mark as done'}
        successMessage={completed ? 'Meeting notes updated' : 'Meeting notes saved'}
        onSubmit={async (values) => {
          const body = {
            notes: values.notes,
            actionItems: values.actionItems
              .split('\n')
              .map((line) => line.trim())
              .filter(Boolean),
          }
          const { data } = completed
            ? await api.put(`/appointments/${appointment._id}/notes`, body)
            : await api.post(`/appointments/${appointment._id}/complete`, body)
          onChange(data)
        }}
      >
        {(form) => (
          <>
            <FormField form={form} name="notes" label="What you discussed">
              {(field) => <Textarea rows={5} {...field} />}
            </FormField>
            <FormField
              form={form}
              name="actionItems"
              label="Action items"
              description="One per line, up to 10."
            >
              {(field) => <Textarea rows={4} {...field} />}
            </FormField>
          </>
        )}
      </FormDialog>
    </Sheet>
  )
}
