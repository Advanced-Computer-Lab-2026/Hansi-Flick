import { useWatch } from 'react-hook-form'
import EmptyState from '@/components/EmptyState'
import WeekCalendar from '@/components/WeekCalendar'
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
import { SLOT_TYPE_LABELS } from '@/constants'
import { NOT_CHOSEN, SLOT_TYPE_ORDER, chosenCourses, describeSlot } from './template-helpers'

// The courses part of the template form: tick a course, choose its lecture,
// tutorial and lab groups, and see the week it makes (clashes are outlined).
export default function TemplateCoursePicker({ form, offerings, loading, ready }) {
  const courses = useWatch({ control: form.control, name: 'courses' }) ?? {}
  const error = form.formState.errors.courses?.message

  if (!ready) {
    return (
      <p className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
        Choose a term, major and semester to see the courses offered to that group.
      </p>
    )
  }
  if (loading) {
    return (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-14 w-full" />
        <Skeleton className="h-14 w-full" />
      </div>
    )
  }
  if (offerings.length === 0) {
    return (
      <div className="rounded-lg border">
        <EmptyState
          title="No published courses for this group"
          description="Only published offerings for this term, major and semester can be scheduled. Ask the administrator to publish them."
        />
      </div>
    )
  }

  const chosen = chosenCourses(courses, offerings)
  const totalHours = chosen.reduce((sum, { course }) => sum + course.creditHours, 0)
  const previewSlots = chosen.flatMap(({ course, slots }) =>
    slots.map((slot) => ({
      ...slot,
      id: slot._id,
      courseCode: course.code,
      courseName: course.name,
    })),
  )

  // Ticking a course pre-selects any slot type that has only one group.
  const toggle = (offering, included) => {
    const picks = { included }
    for (const type of SLOT_TYPE_ORDER) {
      const options = offering.slots.filter((slot) => slot.slotType === type)
      picks[type] = included && options.length === 1 ? options[0]._id : NOT_CHOSEN
    }
    form.setValue(`courses.${offering._id}`, picks, { shouldDirty: true })
  }

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <ul className="flex flex-col border-t border-foreground">
        {offerings.map((offering) => {
          const picks = courses[offering._id] ?? {}
          const checkboxId = `course-${offering._id}`
          return (
            <li key={offering._id} className="flex flex-col gap-3 border-b py-3">
              <div className="flex items-center gap-3">
                <Checkbox
                  id={checkboxId}
                  checked={Boolean(picks.included)}
                  onCheckedChange={(checked) => toggle(offering, checked === true)}
                />
                <Label
                  htmlFor={checkboxId}
                  className="flex flex-1 items-baseline gap-2 font-normal"
                >
                  <span className="font-mono text-sm">{offering.course.code}</span>
                  <span>{offering.course.name}</span>
                </Label>
                <span className="font-mono text-xs text-muted-foreground">
                  {offering.course.creditHours} h
                </span>
              </div>
              {picks.included && (
                <div className="flex flex-col gap-2 pl-7">
                  {SLOT_TYPE_ORDER.filter((type) =>
                    offering.slots.some((slot) => slot.slotType === type),
                  ).map((type) => {
                    const selectId = `${checkboxId}-${type}`
                    return (
                      <SlotSelect
                        key={type}
                        id={selectId}
                        label={SLOT_TYPE_LABELS[type]}
                        slots={offering.slots.filter((slot) => slot.slotType === type)}
                        value={picks[type] ?? NOT_CHOSEN}
                        onChange={(value) =>
                          form.setValue(`courses.${offering._id}.${type}`, value, {
                            shouldDirty: true,
                          })
                        }
                      />
                    )
                  })}
                </div>
              )}
            </li>
          )
        })}
      </ul>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      <div className="flex items-baseline justify-between">
        <h3 className="text-lg font-semibold">Week preview</h3>
        <span className="text-sm text-muted-foreground">
          {chosen.length} {chosen.length === 1 ? 'course' : 'courses'} ·{' '}
          <span className="font-mono">{totalHours}</span> credit hours
        </span>
      </div>
      <WeekCalendar slots={previewSlots} size="compact" caption="Template week preview" />
    </div>
  )
}

function SlotSelect({ id, label, slots, value, onChange }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <Label htmlFor={id} className="w-16 shrink-0 text-muted-foreground">
        {label}
      </Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger id={id} className="h-9 w-full min-w-0 bg-card">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NOT_CHOSEN}>Not chosen yet</SelectItem>
          {slots.map((slot) => (
            <SelectItem key={slot._id} value={slot._id}>
              {describeSlot(slot)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}
