import { useState } from 'react'
import { useFieldArray, useWatch } from 'react-hook-form'
import { ChevronsUpDown } from 'lucide-react'
import FormSheet from '@/components/form/FormSheet'
import FormField from '@/components/form/FormField'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import {
  Command,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandItem,
} from '@/components/ui/command'
import StatusBadge from '@/components/StatusBadge'
import { PUBLICATION_STATUS, SLOT_TYPES } from '@/constants'
import api from '@/lib/api'
import EligibleGroupsField from './EligibleGroupsField'
import { InstructorFields } from './GroupFields'
import OfferingGroups from './OfferingGroups'
import {
  DEFAULT_ELECTIVE_KEYS,
  blankGroup,
  courseReady,
  eligibleLabel,
  groupTypes,
  isElective,
  keysToGroups,
  offeringSchema,
  termLabel,
} from './offering-helpers'

const DEFAULTS = { course: '', instructors: [''], eligibleGroups: [], groups: [] }
function Fields({ form, courses, taken, term }) {
  const [picker, setPicker] = useState(false)
  const groups = useWatch({ control: form.control, name: 'groups' }) ?? []
  const courseId = useWatch({ control: form.control, name: 'course' })
  const course = courses.find((c) => c._id === courseId)
  const { fields, append, remove, replace } = useFieldArray({
    control: form.control,
    name: 'groups',
  })
  const choose = (course) => {
    form.setValue('course', course._id, { shouldDirty: true, shouldValidate: true })
    form.setValue('eligibleGroups', isElective(course) ? DEFAULT_ELECTIVE_KEYS : [], {
      shouldDirty: true,
    })
    replace(
      groupTypes(course).map((type) => ({
        ...blankGroup(course, type),
        ...(type !== SLOT_TYPES.LECTURE && course.lectureHours > 0 ? { lectureGroup: 1 } : {}),
      })),
    )
    setPicker(false)
  }
  return (
    <>
      <FormField form={form} name="course" label="Catalogue course">
        {(field) => (
          <Popover modal open={picker} onOpenChange={setPicker}>
            <PopoverTrigger asChild>
              <Button
                {...field}
                onChange={undefined}
                type="button"
                variant="outline"
                role="combobox"
                aria-expanded={picker}
                className="h-auto min-h-10 w-full justify-between text-left whitespace-normal"
              >
                {course ? `${course.code} — ${course.name}` : 'Search courses'}
                <ChevronsUpDown className="shrink-0" />
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-80 p-0" align="start">
              <Command>
                <CommandInput placeholder="Search code or name" />
                <CommandList className="max-h-60 overflow-y-auto overscroll-contain">
                  <CommandEmpty>No matching courses for this season.</CommandEmpty>
                  {courses.map((c) => (
                    <CommandItem
                      key={c._id}
                      value={`${c.code} ${c.name}`}
                      disabled={taken.has(c._id) || !courseReady(c)}
                      onSelect={() => choose(c)}
                    >
                      <span>
                        {c.code} — {c.name}
                        <span className="block text-xs text-muted-foreground">
                          {taken.has(c._id)
                            ? 'Already offered in this term'
                            : !courseReady(c)
                              ? 'No fixed curriculum semester; confirm in catalogue'
                              : isElective(c)
                                ? 'Elective: you choose the eligible groups'
                                : eligibleLabel(c.curriculum)}
                        </span>
                      </span>
                    </CommandItem>
                  ))}
                </CommandList>
              </Command>
            </PopoverContent>
          </Popover>
        )}
      </FormField>
      <p className="text-xs text-muted-foreground">
        Only courses available in {termLabel(term)} according to the catalogue are shown.
      </p>
      {course && isElective(course) && <EligibleGroupsField form={form} />}
      {course && !isElective(course) && (
        <div className="rounded-lg border bg-muted p-3">
          <p className="text-sm font-medium">Eligible groups</p>
          <p className="mt-1 text-sm text-muted-foreground">{eligibleLabel(course.curriculum)}</p>
        </div>
      )}
      <InstructorFields form={form} />
      {course && (
        <section className="flex flex-col gap-4 border-t pt-4">
          <OfferingGroups
            form={form}
            course={course}
            groups={groups}
            fields={fields}
            append={append}
            remove={remove}
          />
          {form.formState.errors.groups?.message && (
            <p role="alert" className="text-sm text-destructive">
              {form.formState.errors.groups.message}
            </p>
          )}
        </section>
      )}
      <StatusBadge status={PUBLICATION_STATUS.DRAFT} />
      <p className="text-sm text-muted-foreground">
        Review and publish later to make this offering available for scheduling.
      </p>
    </>
  )
}
export default function OfferingForm({ open, onOpenChange, term, courses, taken, onCreated }) {
  return (
    <FormSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Create course offering"
      description={`Term: ${termLabel(term)}. To use another term, close this form and change the term picker.`}
      schema={offeringSchema}
      defaultValues={DEFAULTS}
      submitLabel="Create draft"
      successMessage="Offering created"
      onSubmit={async ({ eligibleGroups, ...values }) => {
        // An empty choice is refused by the server, under the checklist.
        const course = courses.find((c) => c._id === values.course)
        const { data } = await api.post('/course-offerings', {
          ...values,
          term: term._id,
          ...(isElective(course) ? { eligibleGroups: keysToGroups(eligibleGroups) } : {}),
        })
        onCreated(data)
      }}
    >
      {(form) => (
        <Fields
          form={form}
          courses={courses.filter((course) => course.offeringSeasons?.includes(term.season))}
          taken={taken}
          term={term}
        />
      )}
    </FormSheet>
  )
}
