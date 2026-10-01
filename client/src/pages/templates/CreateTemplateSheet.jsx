import { useEffect, useMemo, useState } from 'react'
import { useWatch } from 'react-hook-form'
import { toast } from 'sonner'
import FormField from '@/components/form/FormField'
import FormSheet from '@/components/form/FormSheet'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { PUBLICATION_STATUS, PUBLICATION_STATUS_LABELS } from '@/constants'
import api, { getErrorMessage } from '@/lib/api'
import TemplateCoursePicker from './TemplateCoursePicker'
import {
  EMPTY_TEMPLATE,
  SEMESTERS,
  TEMPLATE_MAJORS,
  buildTemplateSchema,
  toTemplatePayload,
} from './template-helpers'

// Req 28: create a standard schedule template for a major, semester and study group.
export default function CreateTemplateSheet({ open, onOpenChange, terms, defaultTerm, onCreated }) {
  const schema = useMemo(() => buildTemplateSchema(), [])
  const defaultValues = useMemo(
    () => ({ ...EMPTY_TEMPLATE, term: defaultTerm ?? '' }),
    [defaultTerm],
  )

  const submit = async (values) => {
    const { data } = await api.post('/schedule-templates', toTemplatePayload(values))
    onCreated(data)
  }

  return (
    <FormSheet
      open={open}
      onOpenChange={onOpenChange}
      title="Create template"
      description="A standard weekly schedule for normal students in one major, semester and study group."
      schema={schema}
      defaultValues={defaultValues}
      submitLabel="Create template"
      successMessage="Template created"
      onSubmit={submit}
    >
      {(form) => <TemplateFields form={form} terms={terms} />}
    </FormSheet>
  )
}

function TemplateFields({ form, terms }) {
  const [term, major, semester] = useWatch({
    control: form.control,
    name: ['term', 'major', 'semester'],
  })
  const groupKey = term && major && semester ? `${term}|${major}|${semester}` : null
  const [loaded, setLoaded] = useState({ key: null, list: [] })

  // A new term, major or semester means a new set of courses to choose from.
  useEffect(() => {
    if (!groupKey) return undefined
    let cancelled = false
    form.setValue('courses', {})
    form.setValue('availableOfferings', [])
    api
      .get('/schedule-templates/offerings', { params: { term, major, semester } })
      .then(({ data }) => {
        if (cancelled) return
        setLoaded({ key: groupKey, list: data })
        // Kept in the form so validation and submit see the same courses as the picker.
        form.setValue('availableOfferings', data)
      })
      .catch((error) => !cancelled && toast.error(getErrorMessage(error)))
    return () => {
      cancelled = true
    }
  }, [groupKey, term, major, semester, form])

  const offerings = loaded.key === groupKey ? loaded.list : []

  return (
    <>
      <FormField form={form} name="term" label="Term">
        {({ value, onChange, ...field }) => (
          <Select value={value} onValueChange={onChange}>
            <SelectTrigger className="h-9 w-full min-w-0 bg-card" {...field}>
              <SelectValue placeholder="Choose a term" />
            </SelectTrigger>
            <SelectContent>
              {terms.map((t) => (
                <SelectItem key={t._id} value={t._id}>
                  {t.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </FormField>

      <div className="grid grid-cols-3 gap-4">
        <FormField form={form} name="major" label="Major">
          {({ value, onChange, ...field }) => (
            <Select value={value} onValueChange={onChange}>
              <SelectTrigger className="h-9 w-full min-w-0 bg-card" {...field}>
                <SelectValue placeholder="Choose" />
              </SelectTrigger>
              <SelectContent>
                {TEMPLATE_MAJORS.map((m) => (
                  <SelectItem key={m} value={m}>
                    {m}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </FormField>
        <FormField form={form} name="semester" label="Semester">
          {({ value, onChange, ...field }) => (
            <Select value={value === '' ? '' : String(value)} onValueChange={onChange}>
              <SelectTrigger className="h-9 w-full min-w-0 bg-card" {...field}>
                <SelectValue placeholder="Choose" />
              </SelectTrigger>
              <SelectContent>
                {SEMESTERS.map((s) => (
                  <SelectItem key={s} value={s}>
                    {s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </FormField>
        <FormField form={form} name="studyGroup" label="Study group">
          {(field) => (
            <Input type="number" min={1} inputMode="numeric" placeholder="e.g. 4" {...field} />
          )}
        </FormField>
      </div>

      <FormField
        form={form}
        name="status"
        label="Status"
        description="Drafts can be incomplete. Published templates need every course's lecture, tutorial and lab groups."
      >
        {({ value, onChange, ...field }) => (
          <Select value={value} onValueChange={onChange}>
            <SelectTrigger className="h-9 w-48 bg-card" {...field}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.values(PUBLICATION_STATUS).map((status) => (
                <SelectItem key={status} value={status}>
                  {PUBLICATION_STATUS_LABELS[status]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </FormField>

      <div className="flex flex-col gap-3 pt-2">
        <h3 className="text-lg font-semibold">Courses</h3>
        <TemplateCoursePicker
          form={form}
          offerings={offerings}
          ready={Boolean(groupKey)}
          loading={Boolean(groupKey) && loaded.key !== groupKey}
        />
      </div>
    </>
  )
}
