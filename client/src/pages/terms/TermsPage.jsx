import { useEffect, useState } from 'react'
import { CalendarRange, Pencil, Plus, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'
import DataTable from '@/components/DataTable'
import EmptyState from '@/components/EmptyState'
import FormField from '@/components/form/FormField'
import FormSheet from '@/components/form/FormSheet'
import PageHeader from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { SEASONS, SEASON_LABELS } from '@/constants'
import api, { getErrorMessage } from '@/lib/api'

const DATE_FIELDS = [
  ['termStart', 'Term start'],
  ['termEnd', 'Term end'],
  ['teachingStart', 'Teaching start'],
  ['teachingEnd', 'Teaching end'],
]
const EMPTY_FORM = {
  academicYear: '',
  season: '',
  termStart: '',
  termEnd: '',
  teachingStart: '',
  teachingEnd: '',
  advisingDeadline: '',
  swapDeadline: '',
}
const schema = z
  .object({
    academicYear: z
      .string()
      .trim()
      .regex(/^\d{4}\/\d{4}$/, 'Use the format 2026/2027')
      .refine(
        (value) => Number(value.slice(5)) === Number(value.slice(0, 4)) + 1,
        'Use two consecutive years',
      ),
    season: z.enum(Object.values(SEASONS), { message: 'Choose a season' }),
    ...Object.fromEntries(
      DATE_FIELDS.map(([name, label]) => [name, z.string().min(1, `Enter ${label.toLowerCase()}`)]),
    ),
    advisingDeadline: z.string().min(1, 'Enter an advising deadline'),
    swapDeadline: z.string().min(1, 'Enter a whole-schedule-swap deadline'),
  })
  .superRefine((values, context) => {
    for (const field of ['advisingDeadline', 'swapDeadline']) {
      if (values.termEnd && values[field] && values[field].slice(0, 10) > values.termEnd) {
        context.addIssue({
          code: 'custom',
          path: [field],
          message: 'Deadline must be on or before the term end date (Cairo time)',
        })
      }
    }
    if (/^\d{4}\/\d{4}$/.test(values.academicYear)) {
      const [firstYear, lastYear] = values.academicYear.split('/')
      for (const [field] of DATE_FIELDS) {
        const date = values[field]
        if (date && (date < `${firstYear}-01-01` || date > `${lastYear}-12-31`)) {
          context.addIssue({
            code: 'custom',
            path: [field],
            message: `Date must be between 1 January ${firstYear} and 31 December ${lastYear}`,
          })
        }
      }
    }
    const checks = [
      ['termEnd', values.termEnd <= values.termStart, 'Term end must be after the term start date'],
      [
        'teachingEnd',
        values.teachingEnd <= values.teachingStart,
        'Teaching end must be after the teaching start date',
      ],
      [
        'teachingStart',
        values.teachingStart < values.termStart,
        'Teaching must start within the term',
      ],
      ['teachingEnd', values.teachingEnd > values.termEnd, 'Teaching must end within the term'],
    ]
    for (const [field, invalid, message] of checks) {
      if (invalid && values[field]) context.addIssue({ code: 'custom', path: [field], message })
    }
  })

const dateFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Cairo',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
})
const deadlineFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Cairo',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})
const formatDate = (value) => dateFormatter.format(new Date(value))
const columns = [
  {
    accessorKey: 'academicYear',
    header: 'Academic year',
    cell: ({ getValue }) => <span className="font-mono">{getValue()}</span>,
  },
  { accessorKey: 'season', header: 'Season', cell: ({ getValue }) => SEASON_LABELS[getValue()] },
  {
    accessorKey: 'termStart',
    header: 'Term dates',
    cell: ({ row }) => (
      <div className="flex flex-col gap-1 whitespace-nowrap">
        <span>{formatDate(row.original.termStart)}</span>
        <span className="text-xs text-muted-foreground">to {formatDate(row.original.termEnd)}</span>
      </div>
    ),
  },
  {
    accessorKey: 'teachingStart',
    header: 'Teaching dates',
    cell: ({ row }) => (
      <div className="flex flex-col gap-1 whitespace-nowrap">
        <span>{formatDate(row.original.teachingStart)}</span>
        <span className="text-xs text-muted-foreground">
          to {formatDate(row.original.teachingEnd)}
        </span>
      </div>
    ),
  },
  ...[
    ['advisingDeadline', 'Advising deadline'],
    ['swapDeadline', 'Swap deadline'],
  ].map(([accessorKey, header]) => ({
    accessorKey,
    header,
    cell: ({ getValue }) => (
      <span className="font-mono text-xs whitespace-nowrap">
        {deadlineFormatter.format(new Date(getValue()))}
      </span>
    ),
  })),
]

const inputFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Cairo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

function termFormValues(term) {
  const values = { academicYear: term.academicYear, season: term.season }
  for (const field of Object.keys(EMPTY_FORM).filter(
    (name) => !['academicYear', 'season'].includes(name),
  )) {
    const p = Object.fromEntries(
      inputFormatter.formatToParts(new Date(term[field])).map(({ type, value }) => [type, value]),
    )
    const date = `${p.year}-${p.month}-${p.day}`
    values[field] = field.endsWith('Deadline') ? `${date}T${p.hour}:${p.minute}` : date
  }
  return values
}

// Owner: Layal. Requirements 16 and 17.
export default function TermsPage() {
  const [terms, setTerms] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [attempt, setAttempt] = useState(0)
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [openingId, setOpeningId] = useState(null)
  const defaults = editing ? termFormValues(editing) : EMPTY_FORM

  useEffect(() => {
    let cancelled = false
    api
      .get('/terms')
      .then(({ data }) => {
        if (!cancelled) {
          setTerms(data)
          setError(null)
          setLoading(false)
        }
      })
      .catch((failure) => {
        if (!cancelled) {
          setError(getErrorMessage(failure))
          setLoading(false)
        }
      })
    return () => {
      cancelled = true
    }
  }, [attempt])

  const retry = () => {
    setLoading(true)
    setError(null)
    setAttempt((value) => value + 1)
  }
  const startCreate = () => {
    setEditing(null)
    setOpen(true)
  }
  const startEdit = async (term) => {
    setOpeningId(term._id)
    try {
      const { data } = await api.get(`/terms/${term._id}`)
      setEditing(data)
      setOpen(true)
    } catch (failure) {
      toast.error(getErrorMessage(failure))
    } finally {
      setOpeningId(null)
    }
  }
  const save = async (values) => {
    // Keep the entered Cairo wall times; conversion happens on the backend.
    if (editing) {
      // Omit untouched fields, preserving expired deadlines and saved seconds.
      const changes = Object.fromEntries(
        Object.entries(values).filter(([field, value]) => value !== defaults[field]),
      )
      const { data } = await api.patch(`/terms/${editing._id}`, changes)
      setTerms((current) => current.map((term) => (term._id === data._id ? data : term)))
      return
    }
    const { data } = await api.post('/terms', values)
    setTerms((current) => [data, ...current])
  }

  return (
    <>
      <PageHeader
        title="Academic terms"
        meta="Term dates and registration deadlines · Cairo time"
        actions={
          <Button onClick={startCreate} disabled={loading || Boolean(error) || Boolean(openingId)}>
            <Plus aria-hidden="true" />
            Create term
          </Button>
        }
      />
      {error ? (
        <div role="alert" className="rounded-xl border bg-card">
          <EmptyState
            icon={CalendarRange}
            title="Could not load terms"
            description={error}
            action={
              <Button
                variant="outline"
                onClick={() => {
                  retry()
                  toast('Retrying academic terms')
                }}
              >
                <RefreshCw aria-hidden="true" />
                Try again
              </Button>
            }
          />
        </div>
      ) : (
        <DataTable
          columns={[
            ...columns,
            {
              id: 'actions',
              header: 'Actions',
              enableSorting: false,
              cell: ({ row }) => (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={Boolean(openingId)}
                  onClick={() => startEdit(row.original)}
                  aria-label={`Edit ${SEASON_LABELS[row.original.season]} ${row.original.academicYear}`}
                >
                  <Pencil aria-hidden="true" />
                  {openingId === row.original._id ? 'Loading…' : 'Edit'}
                </Button>
              ),
            },
          ]}
          data={terms}
          loading={loading}
          initialSorting={[{ id: 'termStart', desc: true }]}
          searchPlaceholder="Search academic years or seasons"
          filters={[
            {
              column: 'season',
              label: 'Seasons',
              options: Object.values(SEASONS).map((value) => ({
                value,
                label: SEASON_LABELS[value],
              })),
            },
          ]}
          emptyState={{
            icon: CalendarRange,
            title: 'No academic terms yet',
            description: 'Create a term to set its teaching dates and registration deadlines.',
            action: (
              <Button onClick={startCreate}>
                <Plus aria-hidden="true" />
                Create term
              </Button>
            ),
          }}
        />
      )}
      <FormSheet
        key={open ? (editing?._id ?? 'create') : 'closed'}
        open={open}
        onOpenChange={setOpen}
        title={editing ? 'Edit term' : 'Create term'}
        description="All dates and times use Cairo time (Africa/Cairo). End dates include the entire selected day."
        schema={schema}
        defaultValues={defaults}
        onSubmit={save}
        submitLabel={editing ? 'Save changes' : 'Create term'}
        successMessage={editing ? 'Term updated' : 'Term created'}
      >
        {(form) => (
          <>
            {editing?.identityLocked && (
              <p className="rounded-lg border bg-muted p-3 text-sm text-muted-foreground">
                Academic year and season are locked because offerings or schedules use this term.
                You can still update its dates.
              </p>
            )}
            <FormField
              form={form}
              name="academicYear"
              label="Academic year"
              description="Two consecutive years, for example 2026/2027. Term and teaching dates must fall within these years."
            >
              {(field) => (
                <Input
                  {...field}
                  readOnly={Boolean(editing?.identityLocked)}
                  placeholder="2026/2027"
                  className="font-mono"
                />
              )}
            </FormField>
            <FormField form={form} name="season" label="Season">
              {({ value, onChange, ...field }) => (
                <Select
                  value={value}
                  onValueChange={onChange}
                  disabled={Boolean(editing?.identityLocked)}
                >
                  <SelectTrigger {...field} className="w-full">
                    <SelectValue placeholder="Choose a season" />
                  </SelectTrigger>
                  <SelectContent>
                    {Object.values(SEASONS).map((season) => (
                      <SelectItem key={season} value={season}>
                        {SEASON_LABELS[season]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </FormField>
            <div className="grid gap-4 sm:grid-cols-2">
              {DATE_FIELDS.map(([name, label]) => (
                <FormField key={name} form={form} name={name} label={label}>
                  {(field) => <Input {...field} type="date" className="min-w-0 font-mono" />}
                </FormField>
              ))}
            </div>
            <div className="mt-2 border-t pt-4">
              <h2 className="font-display text-lg font-semibold">Registration deadlines</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {editing
                  ? 'Changed deadlines must be in the future. Unchanged expired deadlines may stay. Both deadlines must be on or before the term end date.'
                  : 'Both deadlines must be in the future and on or before the term end date.'}{' '}
                Advising may close before the term starts.
              </p>
            </div>
            <FormField
              form={form}
              name="advisingDeadline"
              label="Advising deadline"
              description="Date and time in Cairo."
            >
              {(field) => (
                <Input {...field} type="datetime-local" step={60} className="min-w-0 font-mono" />
              )}
            </FormField>
            <FormField
              form={form}
              name="swapDeadline"
              label="Whole-schedule-swap deadline"
              description="For normal-student whole-schedule swaps. Cairo time."
            >
              {(field) => (
                <Input {...field} type="datetime-local" step={60} className="min-w-0 font-mono" />
              )}
            </FormField>
          </>
        )}
      </FormSheet>
    </>
  )
}
