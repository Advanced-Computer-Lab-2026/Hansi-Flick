import { useEffect } from 'react'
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
import { SLOT_TYPE_LABELS, SLOT_TYPES } from '@/constants'
import { entryCalendarItems } from '@/pages/schedules/schedule-helpers'
import {
  NOT_CHOSEN,
  SLOT_TYPE_ORDER,
  chosenCourses,
  describeSlot,
  followsStudyGroup,
  lectureGroupOf,
  studyGroupSlots,
} from './template-helpers'

// The courses part of the template form: tick a course and see the week it makes
// (clashes are outlined). Core courses fill in the study group's own groups: group
// N takes tutorial and lab N and the lecture group they belong to. Electives keep
// a choice of groups.
export default function TemplateCoursePicker({ form, offerings, loading, ready }) {
  const courses = useWatch({ control: form.control, name: 'courses' }) ?? {}
  const studyGroupValue = useWatch({ control: form.control, name: 'studyGroup' })
  const error = form.formState.errors.courses?.message

  const parsed = Number(studyGroupValue)
  const studyGroup = Number.isInteger(parsed) && parsed >= 1 ? parsed : null
  const lectureGroup = studyGroup == null ? null : lectureGroupOf(offerings, studyGroup)

  // The study group's picks for a core course (all "not chosen" without a group).
  const corePicks = (offering) => {
    const own = studyGroup == null ? {} : studyGroupSlots(offering, studyGroup, lectureGroup)
    return Object.fromEntries(SLOT_TYPE_ORDER.map((type) => [type, own[type]?._id ?? NOT_CHOSEN]))
  }

  // Keep ticked core courses in step with the study group, also when it changes
  // or when an existing template is opened.
  useEffect(() => {
    const current = form.getValues('courses') ?? {}
    for (const offering of offerings) {
      const picks = current[offering._id]
      if (!picks?.included || !followsStudyGroup(offering)) continue
      const own = studyGroup == null ? {} : studyGroupSlots(offering, studyGroup, lectureGroup)
      for (const type of SLOT_TYPE_ORDER) {
        const value = own[type]?._id ?? NOT_CHOSEN
        if ((picks[type] ?? NOT_CHOSEN) !== value) {
          form.setValue(`courses.${offering._id}.${type}`, value, { shouldDirty: true })
        }
      }
    }
  }, [form, offerings, studyGroup, lectureGroup])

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
  const previewSlots = chosen.flatMap(({ course, slots }) => entryCalendarItems(course, slots))

  // Ticking a core course fills in the study group's groups; ticking an elective
  // pre-selects any slot type that has only one group.
  const toggle = (offering, included) => {
    let picks = { included }
    if (included && followsStudyGroup(offering)) {
      picks = { included, ...corePicks(offering) }
    } else {
      for (const type of SLOT_TYPE_ORDER) {
        const options = offering.slots.filter((slot) => slot.slotType === type)
        picks[type] = included && options.length === 1 ? options[0]._id : NOT_CHOSEN
      }
    }
    form.setValue(`courses.${offering._id}`, picks, { shouldDirty: true })
  }

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        Each course uses this study group's own tutorial and lab groups and the lecture group they
        belong to. Electives let you choose their groups.
      </p>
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
              {picks.included && followsStudyGroup(offering) && (
                <StudyGroupSlots
                  offering={offering}
                  studyGroup={studyGroup}
                  lectureGroup={lectureGroup}
                />
              )}
              {picks.included && !followsStudyGroup(offering) && (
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

// A core course's groups, filled in from the study group (read only).
function StudyGroupSlots({ offering, studyGroup, lectureGroup }) {
  if (studyGroup == null) {
    return (
      <p className="pl-7 text-sm text-muted-foreground">
        Enter the study group to fill in this course's groups.
      </p>
    )
  }
  const own = studyGroupSlots(offering, studyGroup, lectureGroup)
  const types = SLOT_TYPE_ORDER.filter((type) =>
    offering.slots.some((slot) => slot.slotType === type),
  )
  return (
    <dl className="flex flex-col gap-2 pl-7">
      {types.map((type) => {
        const slot = own[type]
        const number = type === SLOT_TYPES.LECTURE ? lectureGroup : studyGroup
        return (
          <div key={type} className="flex min-w-0 items-baseline gap-3">
            <dt className="w-16 shrink-0 text-sm text-muted-foreground">
              {SLOT_TYPE_LABELS[type]}
            </dt>
            <dd className="min-w-0 text-sm">
              {slot ? (
                describeSlot(slot)
              ) : (
                <span className="text-destructive">
                  {number == null
                    ? `No course has tutorial or lab ${studyGroup} yet, so its lecture group is unknown.`
                    : `This course has no ${SLOT_TYPE_LABELS[type].toLowerCase()} ${number} yet. Add it in the course offering first.`}
                </span>
              )}
            </dd>
          </div>
        )
      })}
    </dl>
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
