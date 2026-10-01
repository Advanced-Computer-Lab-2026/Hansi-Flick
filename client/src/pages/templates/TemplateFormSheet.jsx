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
  templateToFormValues,
  toTemplatePayload,
} from './template-helpers'

const groupKeyOf = ({ term, major, semester } = {}) =>
  term && major && semester ? `${term}|${major}|${semester}` : null

// Req 28 (create) and req 29 (edit, when `template` is given).
// While students are in the group (`studentCount` > 0) its major, semester and
// number are locked and it stays published; the server enforces the same rules.
export default function TemplateFormSheet({
  open,
  onOpenChange,
  terms,
  defaultTerm,
  template,
  studentCount = 0,
  onSaved,
}) {
  const isEdit = Boolean(template)
  const schema = useMemo(() => buildTemplateSchema(), [])
  const defaultValues = useMemo(
    () =>
      isEdit ? templateToFormValues(template) : { ...EMPTY_TEMPLATE, term: defaultTerm ?? '' },
    [isEdit, template, defaultTerm],
  )

  const submit = async (values) => {
    const payload = toTemplatePayload(values)
    const { data } = isEdit
      ? await api.put(`/schedule-templates/${template._id}`, payload)
      : await api.post('/schedule-templates', payload)
    onSaved(isEdit ? data.template : data)
  }

  return (
    <FormSheet
      open={open}
      onOpenChange={onOpenChange}
      title={isEdit ? 'Edit template' : 'Create template'}
      description={
        isEdit
          ? 'Changes apply to every student already in this group.'
          : 'A standard weekly schedule for normal students in one major, semester and study group.'
      }
      schema={schema}
      defaultValues={defaultValues}
      submitLabel={isEdit ? 'Save changes' : 'Create template'}
      successMessage={isEdit ? 'Template updated' : 'Template created'}
      onSubmit={submit}
    >
      {(form) => (
        <TemplateFields form={form} terms={terms} template={template} studentCount={studentCount} />
      )}
    </FormSheet>
  )
}

function TemplateFields({ form, terms, template, studentCount }) {
  const isEdit = Boolean(template)
  const locked = studentCount > 0
  const [term, major, semester] = useWatch({
    control: form.control,
    name: ['term', 'major', 'semester'],
  })
  const groupKey = groupKeyOf({ term, major, semester })
  const [loaded, setLoaded] = useState({ key: null, list: [] })

  // A new term, major or semester means a new set of courses to choose from. The
  // group the form opened with keeps its chosen courses (editing).
  useEffect(() => {
    if (!groupKey) return undefined
    let cancelled = false
    if (groupKey !== groupKeyOf(form.formState.defaultValues)) form.setValue('courses', {})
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

  // Courses in the saved template that can no longer be scheduled (e.g. unpublished).
  const unavailable =
    isEdit && loaded.key === groupKey && groupKey === groupKeyOf(templateToFormValues(template))
      ? template.entries.filter((entry) => !offerings.some((o) => o._id === entry.offering))
      : []

  const lockedHint = locked
    ? `${studentCount} ${studentCount === 1 ? 'student is' : 'students are'} in this group, so this can't change.`
    : undefined

  return (
    <>
      <FormField
        form={form}
        name="term"
        label="Term"
        description={isEdit ? 'A template stays in its term.' : undefined}
      >
        {({ value, onChange, ...field }) => (
          <Select value={value} onValueChange={onChange} disabled={isEdit}>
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
            <Select value={value} onValueChange={onChange} disabled={locked}>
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
            <Select
              value={value === '' ? '' : String(value)}
              onValueChange={onChange}
              disabled={locked}
            >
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
            <Input
              type="number"
              min={1}
              inputMode="numeric"
              placeholder="e.g. 4"
              disabled={locked}
              {...field}
            />
          )}
        </FormField>
      </div>
      {lockedHint && <p className="-mt-2 text-xs text-muted-foreground">{lockedHint}</p>}

      <FormField
        form={form}
        name="status"
        label="Status"
        description={
          locked
            ? 'Stays published while students are in this group.'
            : "Drafts can be incomplete. Published templates need every course's lecture, tutorial and lab groups."
        }
      >
        {({ value, onChange, ...field }) => (
          <Select value={value} onValueChange={onChange}>
            <SelectTrigger className="h-9 w-48 bg-card" {...field}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.values(PUBLICATION_STATUS).map((status) => (
                <SelectItem
                  key={status}
                  value={status}
                  disabled={locked && status !== PUBLICATION_STATUS.PUBLISHED}
                >
                  {PUBLICATION_STATUS_LABELS[status]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </FormField>

      <div className="flex flex-col gap-3 pt-2">
        <h3 className="text-lg font-semibold">Courses</h3>
        {unavailable.length > 0 && (
          <p
            role="status"
            className="rounded-lg bg-warning px-3 py-2 text-sm text-warning-foreground"
          >
            {unavailable.map((entry) => entry.course.code).join(', ')}{' '}
            {unavailable.length === 1 ? 'is' : 'are'} no longer published for this group and will be
            removed when you save.
          </p>
        )}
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
