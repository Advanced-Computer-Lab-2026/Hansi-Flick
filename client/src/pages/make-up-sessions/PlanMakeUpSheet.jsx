import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { z } from 'zod'
import StatusBadge from '@/components/StatusBadge'
import StudentId from '@/components/StudentId'
import FormField from '@/components/form/FormField'
import FormSheet from '@/components/form/FormSheet'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { DAY_LABELS, formatTimeRange } from '@/constants'
import api, { getErrorMessage } from '@/lib/api'
import { addDays, cairoNow, formatDay, groupLabel } from './make-up-format'

// Owner: Layal (Sprint 3, feature 2). The Coordinator plans a make-up or extra session
// in three steps on one sheet:
//   1. the course and the lecture, tutorial or lab group, and the dates to search
//   2. every daily slot in those dates, best first: "All 17 free", or "2 of 17 busy"
//      with who and why (classes, other make-up sessions, advising appointments)
//   3. the rooms free at the chosen time (the group's usual rooms first), and a reason
// The server checks everything again when booking.

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
// How many times show before "Show all".
const FIRST_TIMES = 8
// How many busy students an option lists before "and N more".
const FIRST_CLASHES = 6

const schema = z
  .object({
    offering: z.string().min(1, 'Choose a course'),
    slot: z.string().min(1, 'Choose a group'),
    from: z.string().regex(ISO_DATE, 'Choose a start date'),
    to: z.string().regex(ISO_DATE, 'Choose an end date'),
    time: z.string().min(1, 'Choose a time'),
    room: z.string().min(1, 'Choose a room'),
    reason: z
      .string()
      .trim()
      .min(1, 'Say why the session is needed')
      .max(500, 'Keep the reason under 500 characters'),
  })
  .refine((v) => v.to >= v.from, { path: ['to'], message: 'End on or after the start date' })

// Loads `url` whenever `key` changes; null key means nothing to load yet. The result
// is kept with its key, so a stale answer never shows for a newer choice.
function useKeyedLoad(key, url) {
  const [result, setResult] = useState({ key: null, data: null, error: null })
  useEffect(() => {
    if (!key) return undefined
    let active = true
    api
      .get(url)
      .then(({ data }) => active && setResult({ key, data, error: null }))
      .catch((error) => active && setResult({ key, data: null, error: getErrorMessage(error) }))
    return () => {
      active = false
    }
  }, [key, url])
  const current = key && result.key === key
  return {
    loading: Boolean(key) && !current,
    data: current ? result.data : null,
    error: current ? result.error : null,
  }
}

function clashBadge(option) {
  if (option.clashCount === 0) {
    return { label: `All ${option.totalStudents} free`, tone: 'success' }
  }
  const share = option.clashCount / Math.max(option.totalStudents, 1)
  return {
    label: `${option.clashCount} of ${option.totalStudents} busy`,
    tone: share <= 0.1 ? 'warning' : 'danger',
  }
}

function TimeOptions({ options, value, onChange, id, ...aria }) {
  const [showAll, setShowAll] = useState(false)
  const shown = showAll ? options : options.slice(0, FIRST_TIMES)
  const selected = options.find((o) => `${o.date}|${o.startTime}` === value)

  if (!options.length) {
    return (
      <p id={id} className="text-sm text-muted-foreground">
        No teaching days in these dates. Pick other dates.
      </p>
    )
  }
  return (
    <div className="flex flex-col gap-3">
      <div id={id} role="radiogroup" className="flex flex-col gap-2" {...aria}>
        {shown.map((option) => {
          const key = `${option.date}|${option.startTime}`
          const isSelected = key === value
          const badge = clashBadge(option)
          return (
            <Button
              key={key}
              type="button"
              role="radio"
              aria-checked={isSelected}
              variant={isSelected ? 'secondary' : 'outline'}
              onClick={() => onChange(key)}
              className="h-auto w-full justify-between gap-3 py-2 whitespace-normal"
            >
              <span className="flex flex-wrap items-baseline gap-x-2 text-left">
                <span>{formatDay(option.date, { year: false })}</span>
                <span className="font-mono text-muted-foreground">
                  {formatTimeRange(option.startTime, option.endTime)}
                </span>
              </span>
              <StatusBadge label={badge.label} tone={badge.tone} />
            </Button>
          )
        })}
      </div>
      {options.length > FIRST_TIMES && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="self-start"
          onClick={() => setShowAll((all) => !all)}
        >
          {showAll ? 'Show the best times only' : `Show all ${options.length} times`}
        </Button>
      )}
      {selected && selected.clashes.length > 0 && (
        <div className="flex flex-col gap-1 rounded-md border p-3 text-sm">
          <span className="font-medium">
            Busy at {formatDay(selected.date, { year: false })},{' '}
            <span className="font-mono">
              {formatTimeRange(selected.startTime, selected.endTime)}
            </span>
          </span>
          <ul className="flex flex-col gap-1 text-muted-foreground">
            {selected.clashes.slice(0, FIRST_CLASHES).map((clash) => (
              <li key={clash.student._id} className="flex flex-wrap items-baseline gap-x-2">
                <span className="text-foreground">{clash.student.fullName ?? 'A student'}</span>
                {clash.student.studentId && <StudentId studentId={clash.student.studentId} />}
                <span>{clash.reasons.join(', ')}</span>
              </li>
            ))}
          </ul>
          {selected.clashes.length > FIRST_CLASHES && (
            <span className="text-xs text-muted-foreground">
              and {selected.clashes.length - FIRST_CLASHES} more
            </span>
          )}
        </div>
      )}
    </div>
  )
}

function PlannerFields({ form, offerings }) {
  const [offeringId, slotId, from, to, time] = form.watch([
    'offering',
    'slot',
    'from',
    'to',
    'time',
  ])
  const offering = offerings?.find((o) => o._id === offeringId)
  const group = offering?.groups.find((g) => g._id === slotId)

  const validRange = ISO_DATE.test(from ?? '') && ISO_DATE.test(to ?? '') && to >= from
  const timesKey = slotId && validRange ? `${slotId}|${from}|${to}` : null
  const times = useKeyedLoad(
    timesKey,
    `/make-up-sessions/free-times?${new URLSearchParams({ slot: slotId, from, to })}`,
  )

  const [date, startTime] = (time ?? '').split('|')
  const roomsKey = slotId && date && startTime ? `${slotId}|${time}` : null
  const rooms = useKeyedLoad(
    roomsKey,
    `/make-up-sessions/free-rooms?${new URLSearchParams({ slot: slotId, date, startTime })}`,
  )

  // A choice clears the choices that depend on it.
  const clear = (...names) => names.forEach((name) => form.setValue(name, ''))

  return (
    <>
      <FormField form={form} name="offering" label="Course">
        {(field) =>
          offerings ? (
            <Select
              value={field.value}
              onValueChange={(value) => {
                field.onChange(value)
                clear('slot', 'time', 'room')
              }}
            >
              <SelectTrigger id={field.id} aria-invalid={field['aria-invalid']} className="w-full">
                <SelectValue placeholder="Choose a course offered this term" />
              </SelectTrigger>
              <SelectContent>
                {offerings.map((o) => (
                  <SelectItem key={o._id} value={o._id}>
                    <span className="font-mono">{o.course?.code}</span> {o.course?.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <Skeleton className="h-9 w-full" />
          )
        }
      </FormField>

      <FormField form={form} name="slot" label="Group">
        {(field) => (
          <Select
            value={field.value}
            disabled={!offering}
            onValueChange={(value) => {
              field.onChange(value)
              clear('time', 'room')
            }}
          >
            <SelectTrigger id={field.id} aria-invalid={field['aria-invalid']} className="w-full">
              <SelectValue
                placeholder={
                  offering ? 'Choose a lecture, tutorial or lab group' : 'Choose a course first'
                }
              />
            </SelectTrigger>
            <SelectContent>
              {(offering?.groups ?? []).map((g) => (
                <SelectItem key={g._id} value={g._id} disabled={g.studentCount === 0}>
                  {groupLabel(g)} ·{' '}
                  {g.studentCount === 0 ? 'no students yet' : `${g.studentCount} students`}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </FormField>
      {group && (
        <p className="-mt-2 text-xs text-muted-foreground">
          Usually meets{' '}
          {group.meetings
            .map(
              (m) => `${DAY_LABELS[m.day]} ${formatTimeRange(m.startTime, m.endTime)} in ${m.room}`,
            )
            .join('; ')}
        </p>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        {[
          ['from', 'Search from'],
          ['to', 'Search to'],
        ].map(([name, label]) => (
          <FormField key={name} form={form} name={name} label={label}>
            {(field) => (
              <Input
                {...field}
                type="date"
                min={cairoNow().date}
                className="min-w-0 font-mono"
                onChange={(event) => {
                  field.onChange(event)
                  clear('time', 'room')
                }}
              />
            )}
          </FormField>
        ))}
      </div>

      <FormField form={form} name="time" label="Time">
        {(field) => {
          if (!slotId) {
            return (
              <p id={field.id} className="text-sm text-muted-foreground">
                Choose a group to see when its students are free.
              </p>
            )
          }
          if (times.loading) return <Skeleton className="h-40 w-full" />
          if (times.error) {
            return (
              <p id={field.id} className="text-sm text-danger-foreground">
                {times.error}
              </p>
            )
          }
          if (!times.data) return null
          return (
            <TimeOptions
              options={times.data.options}
              value={field.value}
              onChange={(value) => {
                field.onChange(value)
                clear('room')
              }}
              id={field.id}
              aria-invalid={field['aria-invalid']}
              aria-describedby={field['aria-describedby']}
            />
          )
        }}
      </FormField>

      <FormField form={form} name="room" label="Room">
        {(field) => {
          if (!time) {
            return (
              <p id={field.id} className="text-sm text-muted-foreground">
                Choose a time to see the rooms that are free then.
              </p>
            )
          }
          if (rooms.loading) return <Skeleton className="h-9 w-full" />
          if (rooms.error) {
            return (
              <p id={field.id} className="text-sm text-danger-foreground">
                {rooms.error}
              </p>
            )
          }
          if (!rooms.data?.rooms.length) {
            return (
              <p id={field.id} className="text-sm text-muted-foreground">
                Every room is taken at that time. Pick another time.
              </p>
            )
          }
          const usual = new Set(rooms.data.usualRooms)
          return (
            <Select value={field.value} onValueChange={field.onChange}>
              <SelectTrigger id={field.id} aria-invalid={field['aria-invalid']} className="w-full">
                <SelectValue placeholder={`${rooms.data.rooms.length} rooms free`} />
              </SelectTrigger>
              <SelectContent>
                {rooms.data.rooms.map((room) => (
                  <SelectItem key={room} value={room}>
                    <span className="font-mono">{room}</span>
                    {usual.has(room) && (
                      <span className="text-muted-foreground"> · the group's usual room</span>
                    )}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )
        }}
      </FormField>

      <FormField form={form} name="reason" label="Reason">
        {(field) => (
          <Textarea
            rows={2}
            placeholder="e.g. Lecture cancelled on 3 December for the faculty meeting"
            {...field}
          />
        )}
      </FormField>
    </>
  )
}

export default function PlanMakeUpSheet({ open, onOpenChange, onBooked }) {
  const [offerings, setOfferings] = useState(null)

  useEffect(() => {
    if (!open || offerings) return undefined
    let active = true
    api
      .get('/make-up-sessions/groups')
      .then(({ data }) => active && setOfferings(data.offerings))
      .catch((error) => active && toast.error(getErrorMessage(error, 'Could not load groups')))
    return () => {
      active = false
    }
  }, [open, offerings])

  const today = cairoNow().date
  return (
    <FormSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Plan a make-up session"
      description="Find a time when the whole group is free and a room that is empty then. Every student in the group is notified when you book."
      schema={schema}
      defaultValues={{
        offering: '',
        slot: '',
        from: today,
        to: addDays(today, 13),
        time: '',
        room: '',
        reason: '',
      }}
      submitLabel="Book session"
      successMessage="Make-up session booked. The group's students are notified"
      onSubmit={async (values) => {
        const [date, startTime] = values.time.split('|')
        const { data } = await api.post('/make-up-sessions', {
          slot: values.slot,
          date,
          startTime,
          room: values.room,
          reason: values.reason,
        })
        if (data.clashCount) {
          toast.warning(
            `${data.clashCount} of ${data.totalStudents} students have a clash at that time`,
          )
        }
        await onBooked()
      }}
    >
      {(form) => <PlannerFields form={form} offerings={offerings} />}
    </FormSheet>
  )
}
