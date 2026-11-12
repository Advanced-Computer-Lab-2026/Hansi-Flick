import { useRef } from 'react'
import { useWatch } from 'react-hook-form'
import { z } from 'zod'
import FormSheet from '@/components/form/FormSheet'
import FormField from '@/components/form/FormField'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { SEASON_LABELS } from '@/constants'
import api from '@/lib/api'
import { termLabel } from './offering-helpers'

function TermSelect({ field, choices, placeholder }) {
  return (
    <Select value={field.value} onValueChange={field.onChange} disabled={field.disabled}>
      <SelectTrigger
        id={field.id}
        onBlur={field.onBlur}
        aria-invalid={field['aria-invalid']}
        aria-describedby={field['aria-describedby']}
      >
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {choices.map(({ value, label }) => (
          <SelectItem key={value} value={value}>
            {label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

function Fields({ form, terms }) {
  const year = useWatch({ control: form.control, name: 'sourceYear' })
  const season = useWatch({ control: form.control, name: 'sourceSeason' })
  const source = terms.find((term) => term.academicYear === year && term.season === season)
  const busy = form.formState.isSubmitting
  return (
    <>
      <FormField form={form} name="sourceYear" label="Source academic year">
        {(field) => (
          <TermSelect
            field={{ ...field, disabled: busy }}
            placeholder="Choose a year"
            choices={[...new Set(terms.map((term) => term.academicYear))]
              .sort()
              .reverse()
              .map((value) => ({ value, label: value }))}
          />
        )}
      </FormField>
      <FormField form={form} name="sourceSeason" label="Source season">
        {(field) => (
          <TermSelect
            field={{ ...field, disabled: busy }}
            placeholder="Choose a season"
            choices={terms
              .filter((term) => term.academicYear === year)
              .map((term) => ({ value: term.season, label: SEASON_LABELS[term.season] }))}
          />
        )}
      </FormField>
      <FormField
        form={form}
        name="targetTerm"
        label="Target academic term"
        description="Choose an existing term that starts after the source term."
      >
        {(field) => (
          <TermSelect
            field={{ ...field, disabled: busy }}
            placeholder="Choose a target term"
            choices={terms
              .filter((term) => source && new Date(term.termStart) > new Date(source.termStart))
              .map((term) => ({ value: term._id, label: termLabel(term) }))}
          />
        )}
      </FormField>
      <p className="text-sm text-muted-foreground">
        Copies every source offering, including drafts, with its instructors, eligible groups,
        teaching groups and meetings. Existing target offerings are skipped. Students and
        assignments are not copied. Every copy starts as an unpublished draft with no assigned
        students.
      </p>
      <p className="text-sm text-muted-foreground">
        Room and potential instructor conflicts will be reported. You can publish the first of
        conflicting drafts; the others must resolve their conflicts with published offerings before
        publishing. Different source and target seasons are allowed.
      </p>
    </>
  )
}

export default function DuplicateOfferingsForm({
  open,
  onOpenChange,
  terms,
  targetTerm,
  onDuplicated,
}) {
  const submitting = useRef(false)
  const source = terms.find((term) => new Date(term.termStart) < new Date(targetTerm.termStart))
  const schema = z
    .object({
      sourceYear: z.string().min(1, 'Choose an academic year'),
      sourceSeason: z.string().min(1, 'Choose a season'),
      targetTerm: z.string().min(1, 'Choose a target term'),
    })
    .superRefine((values, ctx) => {
      const from = terms.find(
        (term) => term.academicYear === values.sourceYear && term.season === values.sourceSeason,
      )
      const to = terms.find((term) => term._id === values.targetTerm)
      if (!from)
        ctx.addIssue({
          code: 'custom',
          path: ['sourceSeason'],
          message: 'Choose an existing source term',
        })
      if (!to || (from && new Date(to.termStart) <= new Date(from.termStart)))
        ctx.addIssue({
          code: 'custom',
          path: ['targetTerm'],
          message: 'Choose a term that starts after the source term',
        })
    })
  return (
    <FormSheet
      open={open}
      onOpenChange={(value) => {
        if (!submitting.current) onOpenChange(value)
      }}
      title="Duplicate offerings"
      description="Copy a previous term into an existing target term."
      schema={schema}
      defaultValues={{
        sourceYear: source?.academicYear ?? '',
        sourceSeason: source?.season ?? '',
        targetTerm: targetTerm._id,
      }}
      submitLabel="Duplicate as drafts"
      successMessage="Duplication completed; review the results"
      onSubmit={async (values) => {
        if (submitting.current) return
        submitting.current = true
        try {
          const from = terms.find(
            (term) =>
              term.academicYear === values.sourceYear && term.season === values.sourceSeason,
          )
          const { data } = await api.post('/course-offerings/duplicate', {
            sourceTerm: from._id,
            targetTerm: values.targetTerm,
          })
          onDuplicated(data)
        } finally {
          submitting.current = false
        }
      }}
    >
      {(form) => <Fields form={form} terms={terms} />}
    </FormSheet>
  )
}
