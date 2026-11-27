import { useEffect, useMemo, useState } from 'react'
import { ArrowDown, ArrowUp, GripVertical, X } from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'
import ConfirmDialog from '@/components/ConfirmDialog'
import EmptyState from '@/components/EmptyState'
import FormField from '@/components/form/FormField'
import FormSheet from '@/components/form/FormSheet'
import PageHeader from '@/components/PageHeader'
import StatCard, { StatGroup } from '@/components/StatCard'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import {
  DAY_LABELS,
  DAYS,
  PREFERENCE_CATEGORIES,
  PREFERENCE_CATEGORY_LABELS,
  SEASON_LABELS,
  TIME_PATTERN,
  formatTimeRange,
} from '@/constants'
import api, { getErrorMessage } from '@/lib/api'
import { cn } from '@/lib/utils'

const DAY_VALUES = Object.values(DAYS)
const CATEGORY_VALUES = Object.values(PREFERENCE_CATEGORIES)

const timeField = (label) =>
  z.string().refine((value) => !value || TIME_PATTERN.test(value), `Use HH:mm for ${label}`)

const preferenceSchema = z
  .object({
    preferredDays: z.array(z.string()),
    avoidedDays: z.array(z.string()),
    desiredDaysOff: z.array(z.string()),
    preferredStartTime: timeField('the preferred start time'),
    preferredEndTime: timeField('the preferred end time'),
    avoidedStartTime: timeField('the avoided start time'),
    avoidedEndTime: timeField('the avoided end time'),
    preferredGroups: z.string().refine(
      (value) =>
        !value.trim() ||
        value
          .split(',')
          .map((part) => part.trim())
          .every((part) => /^[1-9]\d*$/.test(part)),
      'Use comma-separated positive group numbers',
    ),
    priorities: z.array(z.string()).refine((values) => {
      const selected = values.filter(Boolean)
      return (
        selected.every((value) => CATEGORY_VALUES.includes(value)) &&
        new Set(selected).size === selected.length
      )
    }, 'Choose each preference category at most once'),
    note: z.string().max(500, 'Keep the note under 500 characters'),
  })
  .refine(
    (values) =>
      (values.preferredStartTime === '') === (values.preferredEndTime === '') &&
      (values.avoidedStartTime === '') === (values.avoidedEndTime === ''),
    {
      path: ['preferredEndTime'],
      message: 'Enter both times in each time range or leave both blank',
    },
  )
  // A day can't be both wanted and avoided (the server checks this too).
  .refine((values) => !values.avoidedDays.some((day) => values.preferredDays.includes(day)), {
    path: ['avoidedDays'],
    message: 'A preferred day cannot also be avoided',
  })
  .refine((values) => !values.desiredDaysOff.some((day) => values.preferredDays.includes(day)), {
    path: ['desiredDaysOff'],
    message: 'A preferred day cannot also be a day off',
  })

const EMPTY_FORM = {
  preferredDays: [],
  avoidedDays: [],
  desiredDaysOff: [],
  preferredStartTime: '',
  preferredEndTime: '',
  avoidedStartTime: '',
  avoidedEndTime: '',
  preferredGroups: '',
  priorities: [],
  note: '',
}

function formValues(preference) {
  const preferredRange = preference?.preferredTimeRanges?.[0] ?? {}
  const avoidedRange = preference?.avoidedTimeRanges?.[0] ?? {}
  return {
    preferredDays: preference?.preferredDays ?? [],
    avoidedDays: preference?.avoidedDays ?? [],
    desiredDaysOff: preference?.desiredDaysOff ?? [],
    preferredStartTime: preferredRange.startTime ?? '',
    preferredEndTime: preferredRange.endTime ?? '',
    avoidedStartTime: avoidedRange.startTime ?? '',
    avoidedEndTime: avoidedRange.endTime ?? '',
    preferredGroups: (preference?.preferredGroups ?? []).join(', '),
    priorities: preference?.priorities ?? [],
    note: preference?.note ?? '',
  }
}

function formatDate(value) {
  if (!value) return 'Not available'
  return new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium' }).format(new Date(value))
}

function formatList(values, labels) {
  return values?.length ? values.map((value) => labels[value] ?? value).join(', ') : 'None selected'
}

function formatRanges(ranges) {
  return ranges?.length
    ? ranges
        .map(
          ({ startTime, endTime, day }) =>
            `${day ? `${DAY_LABELS[day]} ` : ''}${formatTimeRange(startTime, endTime)}`,
        )
        .join(', ')
    : 'None selected'
}

function PreferenceChecks({ value = [], onChange, name }) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {DAY_VALUES.map((day) => {
        const checked = value.includes(day)
        return (
          <Label
            key={`${name}-${day}`}
            className="group/field-label flex items-center gap-2 text-sm font-normal"
          >
            <Checkbox
              checked={checked}
              onCheckedChange={(next) =>
                onChange(next ? [...value, day] : value.filter((selected) => selected !== day))
              }
            />
            {DAY_LABELS[day]}
          </Label>
        )
      })}
    </div>
  )
}

// Drag to reorder (product manager's request); the arrow buttons do the same from the
// keyboard. Categories already ranked are not offered again.
function PriorityFields({ value = [], onChange, id }) {
  const ranked = value.filter(Boolean)
  const available = CATEGORY_VALUES.filter((category) => !ranked.includes(category))
  const [dragged, setDragged] = useState(null)
  // The category waiting for "Remove" to be confirmed.
  const [removing, setRemoving] = useState(null)
  const move = (from, to) => {
    if (to < 0 || to >= ranked.length || from === to) return
    const next = [...ranked]
    const [item] = next.splice(from, 1)
    next.splice(to, 0, item)
    onChange(next)
  }
  return (
    <div className="flex flex-col gap-3">
      {ranked.length > 0 && (
        <ol className="flex flex-col gap-2" aria-label="Ranked categories, most important first">
          {ranked.map((category, index) => (
            <li
              key={category}
              draggable
              onDragStart={() => setDragged(index)}
              onDragOver={(event) => event.preventDefault()}
              onDrop={() => {
                if (dragged !== null) move(dragged, index)
                setDragged(null)
              }}
              onDragEnd={() => setDragged(null)}
              className={cn(
                'flex cursor-grab items-center gap-2 rounded-md border bg-card px-2 py-1.5 active:cursor-grabbing',
                dragged === index && 'opacity-50',
              )}
            >
              <GripVertical className="size-4 text-muted-foreground" aria-hidden="true" />
              <span className="w-6 font-mono text-xs text-muted-foreground">{index + 1}.</span>
              <span className="flex-1 text-sm">{PREFERENCE_CATEGORY_LABELS[category]}</span>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => move(index, index - 1)}
                disabled={index === 0}
                aria-label={`Move ${PREFERENCE_CATEGORY_LABELS[category]} up`}
              >
                <ArrowUp aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => move(index, index + 1)}
                disabled={index === ranked.length - 1}
                aria-label={`Move ${PREFERENCE_CATEGORY_LABELS[category]} down`}
              >
                <ArrowDown aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setRemoving(category)}
                aria-label={`Remove ${PREFERENCE_CATEGORY_LABELS[category]}`}
              >
                <X aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ol>
      )}
      {available.length > 0 ? (
        <Select value="" onValueChange={(category) => onChange([...ranked, category])}>
          <SelectTrigger id={id} className="bg-card">
            <SelectValue
              placeholder={ranked.length ? 'Add another category' : 'Choose a category'}
            />
          </SelectTrigger>
          <SelectContent>
            {available.map((category) => (
              <SelectItem key={category} value={category}>
                {PREFERENCE_CATEGORY_LABELS[category]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : (
        <p className="text-xs text-muted-foreground">Every category is ranked.</p>
      )}
      <ConfirmDialog
        open={Boolean(removing)}
        onOpenChange={(open) => {
          if (!open) setRemoving(null)
        }}
        title={`Remove ${PREFERENCE_CATEGORY_LABELS[removing] ?? 'this category'} from your ranking?`}
        description="The categories below it move up one place. Save your preferences to keep the change."
        confirmLabel="Remove"
        destructive
        onConfirm={() => onChange(ranked.filter((item) => item !== removing))}
      />
    </div>
  )
}

export default function PreferencesPage() {
  const [advisor, setAdvisor] = useState(null)
  const [data, setData] = useState({ term: null, preference: null })
  const [loading, setLoading] = useState(true)
  const [sheetOpen, setSheetOpen] = useState(false)

  const loadData = async () => {
    setLoading(true)
    try {
      const [advisorResponse, preferenceResponse] = await Promise.all([
        api.get('/me/advisor'),
        api.get('/me/preferences'),
      ])
      setAdvisor(advisorResponse.data)
      setData(preferenceResponse.data ?? { term: null, preference: null })
    } catch (error) {
      toast.error(getErrorMessage(error, 'Could not load your preferences'))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    // Data loading is intentionally performed once when the page mounts.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadData()
  }, [])

  const defaults = useMemo(() => formValues(data.preference), [data.preference])
  const editable = Boolean(data.term?.editable)

  const savePreferences = async (values) => {
    const toRange = (startTime, endTime) => (startTime && endTime ? [{ startTime, endTime }] : [])
    const preferredGroups = values.preferredGroups
      .split(',')
      .map((part) => part.trim())
      .filter(Boolean)
      .map(Number)
    const response = await api.put('/me/preferences', {
      preferredDays: values.preferredDays,
      avoidedDays: values.avoidedDays,
      desiredDaysOff: values.desiredDaysOff,
      preferredTimeRanges: toRange(values.preferredStartTime, values.preferredEndTime),
      avoidedTimeRanges: toRange(values.avoidedStartTime, values.avoidedEndTime),
      preferredGroups,
      priorities: values.priorities.filter(Boolean),
      note: values.note,
    })
    setData(response.data)
    await loadData()
  }

  return (
    <>
      <PageHeader
        title="Preferences"
        meta={
          <>
            <span>
              {data.term
                ? `${SEASON_LABELS[data.term.season] ?? data.term.season} ${data.term.academicYear}`
                : 'Current term'}
            </span>
            <span>Advising student</span>
          </>
        }
        actions={
          <Button onClick={() => setSheetOpen(true)} disabled={!editable || loading}>
            {data.preference ? 'Edit preferences' : 'Submit preferences'}
          </Button>
        }
      />

      {loading ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <Skeleton className="h-36 rounded-xl" />
          <Skeleton className="h-36 rounded-xl" />
        </div>
      ) : (
        <>
          <StatGroup>
            <StatCard label="Advisor" value={advisor?.fullName ?? 'Not assigned'} />
            <StatCard label="Preference deadline" value={formatDate(data.term?.advisingDeadline)} />
            <StatCard
              label="Status"
              value={editable ? 'Open for updates' : 'Closed'}
              tone={editable ? 'success' : 'warning'}
            />
          </StatGroup>

          <section className="grid gap-6 lg:grid-cols-2">
            <article className="flex flex-col gap-3 rounded-xl border bg-card p-5">
              <h2 className="font-display text-xl font-semibold">My advisor</h2>
              {advisor ? (
                <div className="flex flex-col gap-1 text-sm">
                  <span className="font-medium">{advisor.fullName}</span>
                  <span className="font-mono text-xs text-muted-foreground">{advisor.email}</span>
                </div>
              ) : (
                <EmptyState
                  title="No advisor assigned"
                  description="A coordinator will assign an advisor before your advising workflow starts."
                />
              )}
            </article>
            <article className="flex flex-col gap-3 rounded-xl border bg-card p-5">
              <h2 className="font-display text-xl font-semibold">Current term</h2>
              <p className="text-sm text-muted-foreground">
                Update your preferences before {formatDate(data.term?.advisingDeadline)}.
                Preferences guide scheduling but do not override course or timetable rules.
              </p>
              {!editable && (
                <p className="text-sm text-warning-foreground">
                  The advising deadline has passed, so updates are locked.
                </p>
              )}
            </article>
          </section>

          {data.preference ? (
            <section className="flex flex-col gap-4 rounded-xl border bg-card p-5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-display text-xl font-semibold">Saved preferences</h2>
                <span className="text-xs text-muted-foreground">
                  Updated {formatDate(data.preference.updatedAt)}
                </span>
              </div>
              <div className="grid gap-4 text-sm sm:grid-cols-2">
                <PreferenceValue
                  label="Preferred days"
                  value={formatList(data.preference.preferredDays, DAY_LABELS)}
                />
                <PreferenceValue
                  label="Avoided days"
                  value={formatList(data.preference.avoidedDays, DAY_LABELS)}
                />
                <PreferenceValue
                  label="Desired days off"
                  value={formatList(data.preference.desiredDaysOff, DAY_LABELS)}
                />
                <PreferenceValue
                  label="Preferred groups"
                  value={formatList(
                    data.preference.preferredGroups,
                    Object.fromEntries(
                      data.preference.preferredGroups?.map((group) => [group, `Group ${group}`]) ??
                        [],
                    ),
                  )}
                />
                <PreferenceValue
                  label="Preferred times"
                  value={formatRanges(data.preference.preferredTimeRanges)}
                />
                <PreferenceValue
                  label="Avoided times"
                  value={formatRanges(data.preference.avoidedTimeRanges)}
                />
                <PreferenceValue
                  label="Priority order"
                  value={formatList(data.preference.priorities, PREFERENCE_CATEGORY_LABELS)}
                />
                <PreferenceValue label="Note" value={data.preference.note || 'None'} />
              </div>
            </section>
          ) : (
            <div className="rounded-xl border bg-card">
              <EmptyState
                title="No preferences submitted"
                description="Tell your advisor which days, times and groups you prefer before the advising deadline."
                action={
                  <Button onClick={() => setSheetOpen(true)} disabled={!editable}>
                    Submit preferences
                  </Button>
                }
              />
            </div>
          )}
        </>
      )}

      <FormSheet
        open={sheetOpen}
        onOpenChange={setSheetOpen}
        title={data.preference ? 'Edit preferences' : 'Submit preferences'}
        description="Rank the categories most important to you. These preferences guide scheduling but cannot override mandatory courses, prerequisites, capacity or clashes."
        schema={preferenceSchema}
        defaultValues={data.preference ? defaults : EMPTY_FORM}
        submitLabel="Save preferences"
        successMessage="Scheduling preferences saved"
        onSubmit={savePreferences}
      >
        {(form) => (
          <>
            <FormField form={form} name="preferredDays" label="Preferred days">
              {(field) => <PreferenceChecks {...field} name="preferred" />}
            </FormField>
            <FormField form={form} name="avoidedDays" label="Avoided days">
              {(field) => <PreferenceChecks {...field} name="avoided" />}
            </FormField>
            <FormField form={form} name="desiredDaysOff" label="Desired days off">
              {(field) => <PreferenceChecks {...field} name="days-off" />}
            </FormField>
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField form={form} name="preferredStartTime" label="Preferred start time">
                {(field) => <Input type="time" {...field} />}
              </FormField>
              <FormField form={form} name="preferredEndTime" label="Preferred end time">
                {(field) => <Input type="time" {...field} />}
              </FormField>
              <FormField form={form} name="avoidedStartTime" label="Avoided start time">
                {(field) => <Input type="time" {...field} />}
              </FormField>
              <FormField form={form} name="avoidedEndTime" label="Avoided end time">
                {(field) => <Input type="time" {...field} />}
              </FormField>
            </div>
            <FormField
              form={form}
              name="preferredGroups"
              label="Preferred groups"
              description="Use comma-separated group numbers, for example 1, 3."
            >
              {(field) => <Input placeholder="1, 3" {...field} />}
            </FormField>
            <FormField form={form} name="priorities" label="Priority order">
              {(field) => <PriorityFields {...field} />}
            </FormField>
            <FormField form={form} name="note" label="Note (optional)">
              {(field) => (
                <Textarea rows={3} placeholder="Anything your advisor should know" {...field} />
              )}
            </FormField>
          </>
        )}
      </FormSheet>
    </>
  )
}

function PreferenceValue({ label, value }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span>{value}</span>
    </div>
  )
}
