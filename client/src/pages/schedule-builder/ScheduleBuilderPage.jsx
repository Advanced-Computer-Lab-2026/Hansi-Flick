import { useEffect, useRef, useState } from 'react'
import { Link, useBlocker, useParams, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import ConfirmDialog from '@/components/ConfirmDialog'
import DataTable from '@/components/DataTable'
import EmptyState from '@/components/EmptyState'
import PageHeader from '@/components/PageHeader'
import StatCard, { StatGroup } from '@/components/StatCard'
import StatusBadge from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ROLES, SEASON_LABELS } from '@/constants'
import { useAuth } from '@/context/auth-context'
import api, { getErrorMessage } from '@/lib/api'
import { displayedCredits, optionalIds, sameSelection } from './builder-helpers'

const courseColumns = [
  {
    accessorKey: 'course.code',
    header: 'Code',
    cell: ({ getValue }) => <span className="font-mono">{getValue()}</span>,
  },
  { accessorKey: 'course.name', header: 'Course' },
  { accessorKey: 'course.creditHours', header: 'Credit hours' },
]

export default function ScheduleBuilderPage() {
  const { id } = useParams()
  const [search] = useSearchParams()
  const { user } = useAuth()
  const practice = import.meta.env.DEV && id === 'practice'
  const term = search.get('term') ?? ''
  return (
    <Builder
      key={`${id}:${term}:${user._id}`}
      studentId={id}
      term={term}
      practice={practice}
      user={user}
    />
  )
}

function Builder({ studentId, term, practice, user }) {
  const [data, setData] = useState(null)
  const [entries, setEntries] = useState([])
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [saving, setSaving] = useState(false)
  const [remove, setRemove] = useState(null)
  const [discard, setDiscard] = useState(false)
  const [resetPractice, setResetPractice] = useState(false)
  const [revision, setRevision] = useState(0)
  const [storageIssue, setStorageIssue] = useState('')
  const storageKey = `layal-schedule-builder-practice-v1:${user._id}`
  const dirty = Boolean(
    data && !sameSelection(optionalIds(entries), optionalIds(data.schedule?.entries ?? [])),
  )
  const blocker = useBlocker(dirty)
  const leaving = useRef(false)

  useEffect(() => {
    if (!dirty) return
    const prevent = (event) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', prevent)
    return () => window.removeEventListener('beforeunload', prevent)
  }, [dirty])

  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      try {
        let result
        if (practice) {
          const { previewBuilder, previewSelection } = await import('./builder-preview')
          result = previewBuilder()
          // Storage can be disabled or stale. Keep the practice draft usable and
          // explain the issue; do not silently claim restored/saved progress.
          try {
            const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null')
            if (saved) {
              if (
                !Number.isInteger(saved.revision) ||
                saved.revision < 1 ||
                !Number.isFinite(Date.parse(saved.savedAt))
              )
                throw new Error('Invalid revision')
              result.schedule.entries = previewSelection(saved.offeringIds)
              result.schedule.updatedAt = saved.savedAt
              if (!controller.signal.aborted) setRevision(saved.revision)
            }
          } catch {
            if (!controller.signal.aborted)
              setStorageIssue(
                'The saved practice draft could not be restored. Use a fresh practice draft or check browser storage.',
              )
          }
        } else {
          const response = await api.get(`/schedule-builder/students/${studentId}`, {
            params: term ? { term } : {},
            signal: controller.signal,
          })
          result = response.data
        }
        if (!controller.signal.aborted) {
          setData(result)
          setEntries(result.schedule?.entries ?? [])
        }
      } catch (failure) {
        if (!controller.signal.aborted) {
          const message = getErrorMessage(failure, 'Could not load schedule builder')
          setError(message)
          toast.error(message)
        }
      }
    }
    load()
    return () => controller.abort()
  }, [studentId, term, practice, retry, storageKey])

  const credits = displayedCredits(
    entries,
    data?.allowance ?? null,
    data?.activatedExtraHours ?? null,
  )
  const editable = data?.editable && !saving
  const selected = new Set(entries.map((entry) => String(entry.offering)))
  const available = (data?.eligibleOfferings ?? []).filter(
    (offering) => !selected.has(String(offering._id)),
  )
  const add = (offering) => {
    if (!editable) return
    if (credits.remaining != null && offering.course.creditHours > credits.remaining) {
      toast.error('This course exceeds the remaining credit hours')
      return
    }
    setEntries((previous) => [
      ...previous,
      { course: offering.course, offering: offering._id, slots: [], isMandatory: false },
    ])
    toast('Course added to unsaved draft')
  }

  async function save() {
    if (!practice || !editable || !dirty) return
    setSaving(true)
    try {
      const { previewSelection } = await import('./builder-preview')
      const ids = optionalIds(entries)
      const validated = previewSelection(ids)
      const previous = JSON.parse(localStorage.getItem(storageKey) ?? 'null')
      if ((previous?.revision ?? 0) !== revision)
        throw new Error(
          'Another tab changed this practice draft. Discard your changes and reload it before saving.',
        )
      const savedAt = new Date().toISOString()
      const next = revision + 1
      localStorage.setItem(
        storageKey,
        JSON.stringify({ offeringIds: ids, revision: next, savedAt }),
      )
      setData((value) => ({
        ...value,
        schedule: { ...value.schedule, entries: validated, updatedAt: savedAt },
      }))
      setEntries(validated)
      setRevision(next)
      setStorageIssue('')
      toast.success('Practice draft saved in this browser')
    } catch (failure) {
      toast.error(failure.message || 'Could not save practice draft')
    } finally {
      setSaving(false)
    }
  }

  const selectedColumns = [
    ...courseColumns,
    {
      id: 'kind',
      header: 'Selection',
      accessorFn: (entry) => (entry.isMandatory ? 'Mandatory' : 'Optional'),
    },
    { id: 'slots', header: 'Assigned slots', accessorFn: (entry) => entry.slots?.length ?? 0 },
    {
      id: 'actions',
      header: 'Action',
      enableSorting: false,
      cell: ({ row }) =>
        row.original.isMandatory ? (
          <span className="text-sm text-muted-foreground">Mandatory removal requires approval</span>
        ) : (
          <Button variant="outline" disabled={!editable} onClick={() => setRemove(row.original)}>
            Remove
          </Button>
        ),
    },
  ]
  const availableColumns = [
    ...courseColumns,
    {
      id: 'actions',
      header: 'Action',
      enableSorting: false,
      cell: ({ row }) => {
        const exceeds =
          credits.remaining != null && row.original.course.creditHours > credits.remaining
        return (
          <div className="flex flex-col gap-1">
            <Button
              variant="outline"
              disabled={!editable || exceeds}
              onClick={() => add(row.original)}
            >
              Add course
            </Button>
            {exceeds && (
              <span className="text-xs text-muted-foreground">Exceeds remaining hours</span>
            )}
          </div>
        )
      },
    },
  ]

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Schedule builder"
        breadcrumbs={[
          {
            label: user.role === ROLES.ADVISOR ? 'Advising students' : 'Students',
            to: user.role === ROLES.ADVISOR ? '/advising-students' : '/students',
          },
          ...(!practice ? [{ label: 'Student workspace', to: `/students/${studentId}` }] : []),
        ]}
        meta={
          data && (
            <>
              <span>{data.student.fullName}</span>
              <span className="font-mono">{data.student.studentId}</span>
              <span>
                {SEASON_LABELS[data.term.season]} {data.term.academicYear}
              </span>
            </>
          )
        }
      />
      {practice && (
        <Button
          className="self-start"
          variant="outline"
          disabled={saving}
          onClick={() => setResetPractice(true)}
        >
          Reset practice draft
        </Button>
      )}
      {practice && (
        <p className="rounded-lg bg-warning p-4 text-sm text-warning-foreground">
          Practice draft with sample courses. Saving uses this browser only. It does not change a
          student’s schedule or reserve seats.
        </p>
      )}
      {error ? (
        <EmptyState
          title="Could not load schedule builder"
          description={error}
          action={
            <Button
              onClick={() => {
                setError('')
                setRetry((value) => value + 1)
              }}
            >
              Try again
            </Button>
          }
        />
      ) : !data ? (
        <>
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-64 w-full" />
        </>
      ) : (
        <>
          {!data.editable && (
            <p role="status" className="rounded-lg bg-warning p-4 text-sm text-warning-foreground">
              {data.blockedReason}
            </p>
          )}
          {storageIssue && (
            <p role="alert" className="text-sm text-danger-foreground">
              {storageIssue}
            </p>
          )}
          {!data.schedule ? (
            <EmptyState
              title="No draft schedule"
              description="Create the student’s draft through the draft-schedule flow before editing courses."
            />
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
                  <StatusBadge status={data.schedule.status} />
                  <span aria-live="polite">
                    {dirty
                      ? 'Unsaved changes'
                      : data.schedule.updatedAt
                        ? `Saved ${new Date(data.schedule.updatedAt).toLocaleString()}`
                        : 'No saved changes'}
                  </span>
                </div>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    disabled={!dirty || saving}
                    onClick={() => setDiscard(true)}
                  >
                    Discard changes
                  </Button>
                  <Button disabled={!editable || !dirty} onClick={save}>
                    {saving ? 'Saving…' : 'Save draft'}
                  </Button>
                </div>
              </div>
              <StatGroup>
                {Object.entries({
                  selected: 'Selected hours',
                  allowed: 'Allowed hours',
                  extra: 'Activated extra hours',
                  remaining: 'Remaining hours',
                }).map(([key, label]) => (
                  <StatCard
                    key={key}
                    label={label}
                    value={credits[key] ?? 'Unavailable'}
                    tone={key === 'remaining' && credits.remaining < 0 ? 'danger' : 'default'}
                  />
                ))}
              </StatGroup>
              {!practice && (
                <p className="text-sm text-muted-foreground">
                  Allowance and activated extra hours will be provided by the advising and
                  settlement integrations.
                </p>
              )}
              <Tabs defaultValue="selected">
                <TabsList>
                  <TabsTrigger value="selected">Selected courses ({entries.length})</TabsTrigger>
                  <TabsTrigger value="available">
                    Available courses ({available.length})
                  </TabsTrigger>
                </TabsList>
                <TabsContent value="selected" className="pt-4">
                  <DataTable
                    columns={selectedColumns}
                    data={entries}
                    searchPlaceholder="Search selected courses"
                    emptyState={{
                      title: 'No courses selected',
                      description: 'An incomplete draft may be saved without assigned slots.',
                    }}
                  />
                </TabsContent>
                <TabsContent value="available" className="pt-4">
                  <DataTable
                    columns={availableColumns}
                    data={available}
                    searchPlaceholder="Search available courses"
                    emptyState={{
                      title: 'No available courses',
                      description: practice
                        ? 'All practice courses are already selected.'
                        : 'Eligible courses will appear after the eligibility integration is connected.',
                    }}
                  />
                </TabsContent>
              </Tabs>
            </>
          )}
          {import.meta.env.DEV && !practice && (
            <Button variant="outline" asChild>
              <Link to="/students/practice/schedule-builder">Open practice draft</Link>
            </Button>
          )}
        </>
      )}
      <ConfirmDialog
        open={Boolean(remove)}
        onOpenChange={(open) => !open && setRemove(null)}
        title={`Remove ${remove?.course.code ?? 'course'}?`}
        description="The optional course will be removed from your unsaved selections. Save the draft to keep the change."
        confirmLabel="Remove course"
        destructive
        onConfirm={async () => {
          setEntries((value) => value.filter((entry) => entry.offering !== remove.offering))
          toast('Course removed from unsaved draft')
        }}
      />
      <ConfirmDialog
        open={discard}
        onOpenChange={setDiscard}
        title="Discard unsaved changes?"
        description="Your selections will return to the last loaded draft."
        confirmLabel="Discard changes"
        destructive
        onConfirm={async () => {
          setEntries(data.schedule.entries)
          toast('Unsaved changes discarded')
        }}
      />
      <ConfirmDialog
        open={resetPractice}
        onOpenChange={setResetPractice}
        title="Reset practice draft?"
        description="Your saved practice selections and unsaved changes will be cleared in this browser. Real schedules are unaffected."
        confirmLabel="Reset practice draft"
        destructive
        onConfirm={async () => {
          const { previewBuilder } = await import('./builder-preview')
          localStorage.removeItem(storageKey)
          const fresh = previewBuilder()
          setData(fresh)
          setEntries(fresh.schedule.entries)
          setRevision(0)
          setStorageIssue('')
          toast('Practice draft reset')
        }}
      />
      <ConfirmDialog
        open={blocker.state === 'blocked'}
        onOpenChange={(open) => {
          if (!open && !leaving.current && blocker.state === 'blocked') blocker.reset()
        }}
        title="Leave without saving?"
        description="Your unsaved course selections will be lost."
        confirmLabel="Leave page"
        destructive
        onConfirm={async () => {
          leaving.current = true
          blocker.proceed()
        }}
      />
    </div>
  )
}
