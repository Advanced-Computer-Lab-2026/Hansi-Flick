import { useMemo, useState } from 'react'
import { z } from 'zod'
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
import { Textarea } from '@/components/ui/textarea'
import { APPOINTMENT_TOPICS, formatTime } from '@/constants'
import api from '@/lib/api'
import { formatDay, topicLabel } from './appointment-format'

// Owner: Goda (Sprint 3, feature 3). The student picks a topic and one of their
// advisor's meeting times. Times that are taken or clash with the student's classes,
// make-up sessions or other appointments are shown greyed out with the reason, so
// the student sees why (the server checks everything again on booking).

const schema = z.object({
  topic: z.string().min(1, 'Choose a topic'),
  time: z.string().min(1, 'Choose a time'),
  studentNote: z.string().max(1000, 'Keep the note under 1000 characters'),
})

function TimePicker({ times, value, onChange, showAll, id, ...aria }) {
  const days = useMemo(() => {
    const byDate = new Map()
    for (const time of times) {
      if (!showAll && !time.available) continue
      if (!byDate.has(time.date)) byDate.set(time.date, [])
      byDate.get(time.date).push(time)
    }
    return [...byDate.entries()]
  }, [times, showAll])

  if (!days.length) {
    return (
      <p id={id} className="text-sm text-muted-foreground">
        No free times in the next two weeks. Show unavailable times to see why.
      </p>
    )
  }
  return (
    <div id={id} className="flex flex-col gap-4" role="radiogroup" {...aria}>
      {days.map(([date, dayTimes]) => (
        <div key={date} className="flex flex-col gap-2">
          <span className="text-sm font-medium">{formatDay(date, { year: false })}</span>
          <div className="flex flex-wrap gap-2">
            {dayTimes.map((time) => {
              const key = `${time.date}|${time.startTime}`
              const selected = value === key
              return (
                <Button
                  key={key}
                  type="button"
                  size="sm"
                  role="radio"
                  aria-checked={selected}
                  variant={selected ? 'default' : 'outline'}
                  disabled={!time.available}
                  title={time.reason ?? undefined}
                  aria-label={`${formatDay(date)} ${formatTime(time.startTime)}${time.reason ? `, unavailable: ${time.reason}` : ''}`}
                  onClick={() => onChange(key)}
                  className="font-mono"
                >
                  {formatTime(time.startTime)}
                </Button>
              )
            })}
          </div>
          {showAll && dayTimes.some((t) => !t.available) && (
            <ul className="flex flex-col gap-0.5 text-xs text-muted-foreground">
              {dayTimes
                .filter((t) => !t.available && t.reason !== 'Already passed')
                .map((t) => (
                  <li key={t.startTime}>
                    <span className="font-mono">{formatTime(t.startTime)}</span>: {t.reason}
                  </li>
                ))}
            </ul>
          )}
        </div>
      ))}
    </div>
  )
}

// `topic` preselects a topic, e.g. Probation when coming from the recovery plan.
export default function BookAppointmentSheet({ open, onOpenChange, data, onBooked, topic = '' }) {
  const [showAll, setShowAll] = useState(false)
  const times = data?.times ?? []
  const freeCount = times.filter((t) => t.available).length

  return (
    <FormSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Book an appointment"
      description={
        data?.availability &&
        `With ${data.advisor.fullName} in ${data.availability.office}, ${data.availability.appointmentLength} minutes. ${freeCount} free time${freeCount === 1 ? '' : 's'} in the next two weeks.`
      }
      schema={schema}
      defaultValues={{ topic, time: '', studentNote: '' }}
      submitLabel="Book appointment"
      successMessage="Appointment booked"
      onSubmit={async (values) => {
        const [date, startTime] = values.time.split('|')
        const { data: appointment } = await api.post('/appointments', {
          date,
          startTime,
          topic: values.topic,
          studentNote: values.studentNote,
        })
        onBooked(appointment)
      }}
    >
      {(form) => (
        <>
          <FormField form={form} name="topic" label="Topic">
            {(field) => (
              <Select value={field.value} onValueChange={field.onChange}>
                <SelectTrigger
                  id={field.id}
                  aria-invalid={field['aria-invalid']}
                  className="w-full"
                >
                  <SelectValue placeholder="What do you want to discuss?" />
                </SelectTrigger>
                <SelectContent>
                  {Object.values(APPOINTMENT_TOPICS).map((topic) => (
                    <SelectItem key={topic} value={topic}>
                      {topicLabel(topic)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </FormField>
          <FormField form={form} name="studentNote" label="Note for your advisor (optional)">
            {(field) => <Textarea rows={3} {...field} />}
          </FormField>
          <div className="flex items-center gap-2">
            <Checkbox
              id="show-all-times"
              checked={showAll}
              onCheckedChange={(checked) => setShowAll(checked === true)}
            />
            <Label htmlFor="show-all-times" className="font-normal">
              Show unavailable times and why
            </Label>
          </div>
          <FormField form={form} name="time" label="Time">
            {(field) => (
              <TimePicker
                times={times}
                value={field.value}
                onChange={field.onChange}
                showAll={showAll}
                id={field.id}
                aria-invalid={field['aria-invalid']}
                aria-describedby={field['aria-describedby']}
              />
            )}
          </FormField>
        </>
      )}
    </FormSheet>
  )
}
