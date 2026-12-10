import { useState } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { useFieldArray } from 'react-hook-form'
import { z } from 'zod'
import ConfirmDialog from '@/components/ConfirmDialog'
import FormField from '@/components/form/FormField'
import FormSheet from '@/components/form/FormSheet'
import TimeInput from '@/components/TimeInput'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { APPOINTMENT_LENGTHS, DAY_LABELS, DAYS, TIME_PATTERN, formatTimeRange } from '@/constants'
import api from '@/lib/api'

// Owner: Goda (Sprint 3, feature 3). The Advisor's weekly meeting windows, office and
// appointment length. The server checks the same rules and reports overlaps.

const windowSchema = z
  .object({
    day: z.string().min(1, 'Choose a day'),
    startTime: z.string().regex(TIME_PATTERN, 'Enter a start time'),
    endTime: z.string().regex(TIME_PATTERN, 'Enter an end time'),
  })
  .refine((w) => w.endTime > w.startTime, {
    message: 'End time must be after start time',
    path: ['endTime'],
  })

const toMinutes = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))

// The same checks as the server, so the wrong window is highlighted: each window fits
// at least one meeting, and windows on the same day don't overlap.
const schema = z
  .object({
    office: z.string().trim().min(1, 'Enter your office').max(60, 'Keep it under 60 characters'),
    appointmentLength: z.string().min(1, 'Choose a length'),
    windows: z.array(windowSchema).min(1, 'Add at least one meeting window'),
  })
  .superRefine((values, ctx) => {
    const length = Number(values.appointmentLength)
    values.windows.forEach((w, index) => {
      if (!TIME_PATTERN.test(w.startTime) || !TIME_PATTERN.test(w.endTime)) return
      if (w.endTime > w.startTime && toMinutes(w.endTime) - toMinutes(w.startTime) < length) {
        ctx.addIssue({
          code: 'custom',
          path: ['windows', index, 'endTime'],
          message: `Too short for a ${length}-minute meeting`,
        })
      }
      const earlier = values.windows
        .slice(0, index)
        .find((o) => o.day === w.day && o.startTime < w.endTime && w.startTime < o.endTime)
      if (earlier) {
        ctx.addIssue({
          code: 'custom',
          path: ['windows', index, 'startTime'],
          message: `Overlaps ${DAY_LABELS[earlier.day]} ${formatTimeRange(earlier.startTime, earlier.endTime)}`,
        })
      }
    })
  })

const NEW_WINDOW = { day: DAYS.SUNDAY, startTime: '12:00', endTime: '13:00' }

function WindowsField({ form }) {
  const { fields, append, remove } = useFieldArray({ control: form.control, name: 'windows' })
  const [removing, setRemoving] = useState(null)
  const listError =
    form.formState.errors.windows?.message ?? form.formState.errors.windows?.root?.message

  return (
    <div className="flex flex-col gap-3">
      <span className="text-sm font-medium">Weekly meeting windows</span>
      {fields.map((item, index) => (
        <div key={item.id} className="flex flex-wrap items-end gap-2">
          <FormField form={form} name={`windows.${index}.day`} label="Day">
            {(field) => (
              <Select value={field.value} onValueChange={field.onChange}>
                <SelectTrigger id={field.id} className="w-36">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.values(DAYS).map((day) => (
                    <SelectItem key={day} value={day}>
                      {DAY_LABELS[day]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </FormField>
          <FormField form={form} name={`windows.${index}.startTime`} label="From">
            {(field) => <TimeInput {...field} />}
          </FormField>
          <FormField form={form} name={`windows.${index}.endTime`} label="To">
            {(field) => <TimeInput {...field} />}
          </FormField>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Remove this window"
            onClick={() => setRemoving(index)}
          >
            <Trash2 />
          </Button>
        </div>
      ))}
      {listError && <p className="text-xs text-destructive">{listError}</p>}
      <Button
        type="button"
        variant="outline"
        className="self-start"
        onClick={() => append(NEW_WINDOW)}
      >
        <Plus data-icon="inline-start" />
        Add window
      </Button>

      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => !open && setRemoving(null)}
        title="Remove this window?"
        description={
          removing !== null && fields[removing]
            ? `${DAY_LABELS[form.getValues(`windows.${removing}.day`)]} ${formatTimeRange(form.getValues(`windows.${removing}.startTime`), form.getValues(`windows.${removing}.endTime`))} is removed when you save. Appointments already booked in it stay booked.`
            : ''
        }
        confirmLabel="Remove window"
        destructive
        onConfirm={() => {
          remove(removing)
          setRemoving(null)
        }}
      />
    </div>
  )
}

export default function MeetingTimesSheet({ open, onOpenChange, availability, onSaved }) {
  const defaults = availability
    ? {
        office: availability.office,
        appointmentLength: String(availability.appointmentLength),
        windows: availability.windows.map(({ day, startTime, endTime }) => ({
          day,
          startTime,
          endTime,
        })),
      }
    : { office: '', appointmentLength: '20', windows: [NEW_WINDOW] }

  return (
    <FormSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Meeting times"
      description="Your advising students book these times. Each window is split into appointments of the length you choose."
      schema={schema}
      defaultValues={defaults}
      submitLabel="Save meeting times"
      successMessage="Meeting times saved"
      onSubmit={async (values) => {
        const { data } = await api.put('/appointments/availability', {
          ...values,
          appointmentLength: Number(values.appointmentLength),
        })
        onSaved(data)
      }}
    >
      {(form) => (
        <>
          <FormField form={form} name="office" label="Office">
            {(field) => <Input placeholder="C3.201" className="font-mono" {...field} />}
          </FormField>
          <FormField form={form} name="appointmentLength" label="Appointment length">
            {(field) => (
              <Select value={field.value} onValueChange={field.onChange}>
                <SelectTrigger id={field.id} className="w-40">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {APPOINTMENT_LENGTHS.map((length) => (
                    <SelectItem key={length} value={String(length)}>
                      {length} minutes
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </FormField>
          <WindowsField form={form} />
        </>
      )}
    </FormSheet>
  )
}
