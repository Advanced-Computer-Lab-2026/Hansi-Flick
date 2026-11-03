import { useState } from 'react'
import { useWatch } from 'react-hook-form'
import ConfirmDialog from '@/components/ConfirmDialog'
import FormField from '@/components/form/FormField'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  DAYS,
  DAY_LABELS,
  MEETING_FREQUENCY_LABELS,
  MEETING_FREQUENCIES,
  MEETING_WEEKS,
  MEETING_WEEKS_LABELS,
  SLOT_TYPES,
  SLOT_TYPE_LABELS,
  TIME_SLOTS,
  formatTimeRange,
} from '@/constants'
import { blankGroup, blankMeeting, groupTypes } from './offering-helpers'

export function SelectField({ form, name, label, options, disabled = false, onValueChange }) {
  return (
    <FormField form={form} name={name} label={label}>
      {({ value, onChange, ...field }) => (
        <Select
          value={value == null ? undefined : String(value)}
          onValueChange={(next) => {
            onChange(next)
            onValueChange?.(next)
          }}
          disabled={disabled}
        >
          <SelectTrigger {...field} className="w-full">
            <SelectValue placeholder="Choose" />
          </SelectTrigger>
          <SelectContent>
            {options.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </FormField>
  )
}

export function InstructorFields({ form }) {
  const names = useWatch({ control: form.control, name: 'instructors' }) ?? ['']
  // Index of the instructor waiting for "Remove" to be confirmed.
  const [removing, setRemoving] = useState(null)
  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-2 font-display text-lg font-semibold">Instructors</legend>
      {names.map((_, index) => (
        <div key={index} className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <FormField form={form} name={`instructors.${index}`} label={`Instructor ${index + 1}`}>
              {(field) => <Input {...field} placeholder="Instructor name" />}
            </FormField>
          </div>
          {names.length > 1 && (
            <Button
              type="button"
              variant="ghost"
              className="mt-6"
              aria-label={`Remove instructor ${index + 1}`}
              onClick={() => setRemoving(index)}
            >
              Remove
            </Button>
          )}
        </div>
      ))}
      <Button
        type="button"
        variant="outline"
        className="self-start"
        onClick={() => form.setValue('instructors', [...names, ''], { shouldDirty: true })}
      >
        Add instructor
      </Button>
      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(open) => {
          if (!open) setRemoving(null)
        }}
        title={`Remove instructor ${(removing ?? 0) + 1}?`}
        description={`${names[removing]?.trim() || 'This instructor'} is removed from this offering when you save.`}
        confirmLabel="Remove"
        destructive
        onConfirm={() =>
          form.setValue(
            'instructors',
            names.filter((_, i) => i !== removing),
            { shouldDirty: true },
          )
        }
      />
    </fieldset>
  )
}

export default function GroupFields({
  form,
  course,
  prefix = '',
  locked = false,
  groups = [],
  nested = false,
  fixedType = false,
  numberLocked = false,
  onNumberChange,
}) {
  const path = (name) => `${prefix}${name}`
  const meetings = useWatch({ control: form.control, name: path('meetings') }) ?? []
  const type = useWatch({ control: form.control, name: path('slotType') })
  const draftGroups = useWatch({ control: form.control, name: 'groups' })
  const lectureNumbers = [
    ...new Set(
      (draftGroups ?? groups)
        .filter((g) => g.slotType === SLOT_TYPES.LECTURE && Number(g.groupNumber) > 0)
        .map((g) => Number(g.groupNumber)),
    ),
  ].sort((a, b) => a - b)
  // Index of the meeting waiting for "Remove" to be confirmed.
  const [removingMeeting, setRemovingMeeting] = useState(null)
  const resetMeetings = (nextType) =>
    form.setValue(path('meetings'), blankGroup(course, nextType).meetings, { shouldDirty: true })
  return (
    <div className="flex flex-col gap-4">
      {locked && (
        <p className="rounded-lg bg-muted p-3 text-sm text-muted-foreground">
          This group is used by students or a template. Its type, number and lecture group are
          fixed.
        </p>
      )}
      {!fixedType && (
        <SelectField
          form={form}
          name={path('slotType')}
          label="Group type"
          disabled={locked}
          options={groupTypes(course).map((value) => ({ value, label: SLOT_TYPE_LABELS[value] }))}
          onValueChange={(nextType) => {
            resetMeetings(nextType)
            form.setValue(path('lectureGroup'), '', { shouldDirty: true })
            form.setValue(path('maxCapacity'), nextType === SLOT_TYPES.LECTURE ? 250 : 25, {
              shouldDirty: true,
            })
          }}
        />
      )}
      <div className="grid grid-cols-2 gap-4">
        <FormField
          form={form}
          name={path('groupNumber')}
          label={`${SLOT_TYPE_LABELS[type]} group number`}
        >
          {(field) => (
            <Input
              {...field}
              type="number"
              min={1}
              step={1}
              readOnly={locked || numberLocked}
              onChange={(event) => {
                onNumberChange?.(event.target.value, field.value)
                field.onChange(event)
              }}
              className="font-mono"
            />
          )}
        </FormField>
        <FormField form={form} name={path('maxCapacity')} label="Capacity">
          {(field) => <Input {...field} type="number" min={1} step={1} className="font-mono" />}
        </FormField>
      </div>
      {!nested &&
        type !== SLOT_TYPES.LECTURE &&
        (course.lectureHours > 0 ? (
          <>
            <SelectField
              form={form}
              name={path('lectureGroup')}
              label="Lecture group"
              disabled={locked}
              options={lectureNumbers.map((number) => ({
                value: String(number),
                label: `Lecture group ${number}`,
              }))}
            />
            {!lectureNumbers.length && (
              <p className="text-sm text-muted-foreground">Add a lecture group first.</p>
            )}
          </>
        ) : (
          <FormField
            form={form}
            name={path('lectureGroup')}
            label="Batch lecture group number"
            description="Use the same batch lecture group number as the student's other courses, even though this course has no lectures."
          >
            {(field) => (
              <Input
                {...field}
                value={field.value ?? ''}
                type="number"
                min={1}
                step={1}
                readOnly={locked}
              />
            )}
          </FormField>
        ))}
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Meeting rows are suggested from the course hours. Adjust them as needed. Times are in
          Cairo.
        </p>
        <Button type="button" variant="ghost" size="sm" onClick={() => resetMeetings(type)}>
          Reset meetings
        </Button>
      </div>
      {form.getFieldState(path('meetings')).error?.message && (
        <p role="alert" className="text-sm text-destructive">
          {form.getFieldState(path('meetings')).error.message}
        </p>
      )}
      {meetings.map((meeting, index) => (
        <fieldset key={`${type}-${index}`} className="rounded-lg border p-4">
          <legend className="px-1 text-sm font-medium">
            Meeting {index + 1} · {MEETING_FREQUENCY_LABELS[meeting.frequency]}
          </legend>
          <div className="flex flex-col gap-3">
            <SelectField
              form={form}
              name={path(`meetings.${index}.frequency`)}
              label={`Meeting ${index + 1} frequency`}
              options={Object.values(MEETING_FREQUENCIES).map((value) => ({
                value,
                label: MEETING_FREQUENCY_LABELS[value],
              }))}
              onValueChange={(value) =>
                form.setValue(
                  path(`meetings.${index}.weeks`),
                  value === MEETING_FREQUENCIES.BIWEEKLY ? MEETING_WEEKS.ODD : undefined,
                  { shouldDirty: true },
                )
              }
            />
            {meeting.frequency === MEETING_FREQUENCIES.BIWEEKLY && (
              <SelectField
                form={form}
                name={path(`meetings.${index}.weeks`)}
                label={`Meeting ${index + 1} weeks`}
                options={Object.values(MEETING_WEEKS).map((value) => ({
                  value,
                  label: MEETING_WEEKS_LABELS[value],
                }))}
              />
            )}
            <SelectField
              form={form}
              name={path(`meetings.${index}.day`)}
              label={`Meeting ${index + 1} day`}
              options={Object.values(DAYS).map((value) => ({ value, label: DAY_LABELS[value] }))}
            />
            <SelectField
              form={form}
              name={path(`meetings.${index}.startTime`)}
              label={`Meeting ${index + 1} time`}
              options={TIME_SLOTS.map((t) => ({
                value: t.startTime,
                label: formatTimeRange(t.startTime, t.endTime),
              }))}
              onValueChange={(start) =>
                form.setValue(
                  path(`meetings.${index}.endTime`),
                  TIME_SLOTS.find((t) => t.startTime === start).endTime,
                  { shouldDirty: true },
                )
              }
            />
            <FormField
              form={form}
              name={path(`meetings.${index}.room`)}
              label={`Meeting ${index + 1} room`}
            >
              {(field) => <Input {...field} placeholder="e.g. C7.201" className="font-mono" />}
            </FormField>
            {meetings.length > 1 && (
              <Button
                type="button"
                variant="ghost"
                className="self-start"
                onClick={() => setRemovingMeeting(index)}
              >
                Remove meeting {index + 1}
              </Button>
            )}
          </div>
        </fieldset>
      ))}
      <Button
        type="button"
        variant="outline"
        className="self-start"
        onClick={() =>
          form.setValue(path('meetings'), [...meetings, blankMeeting()], { shouldDirty: true })
        }
      >
        Add meeting
      </Button>
      <ConfirmDialog
        open={removingMeeting !== null}
        onOpenChange={(open) => {
          if (!open) setRemovingMeeting(null)
        }}
        title={`Remove meeting ${(removingMeeting ?? 0) + 1}?`}
        description="Its day, time and room are removed from this group when you save."
        confirmLabel="Remove"
        destructive
        onConfirm={() =>
          form.setValue(
            path('meetings'),
            meetings.filter((_, i) => i !== removingMeeting),
            { shouldDirty: true },
          )
        }
      />
    </div>
  )
}
