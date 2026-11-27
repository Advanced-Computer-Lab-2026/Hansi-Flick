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
import ScheduleProcessingPanel from '@/pages/schedule-processing/ScheduleProcessingPanel'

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
  const term = search.get('term') ?? ''
  return <Builder key={`${id}:${term}:${user._id}`} studentId={id} term={term} user={user} />
}

function Builder({ studentId, term, user }) {
  const [data, setData] = useState(null)
  const [entries, setEntries] = useState([])
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [saving, setSaving] = useState(false)
  const [remove, setRemove] = useState(null)
  const [discard, setDiscard] = useState(false)
  const [reloadDialog, setReloadDialog] = useState(false)
  const [saveError, setSaveError] = useState('')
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
        const response = await api.get(`/schedule-builder/students/${studentId}`, {
          params: term ? { term } : {},
          signal: controller.signal,
        })
        const result = response.data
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
  }, [studentId, term, retry])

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
  const additionReason = (offering) => {
    if (data.additionBlockedReason) return data.additionBlockedReason
    if (credits.remaining != null && offering.course.creditHours > credits.remaining)
      return 'Exceeds remaining hours'
    const activated = new Set(data.activatedCourseIds ?? [])
    const baseHours = entries
      .filter((entry) => !activated.has(entry.course._id))
      .reduce((sum, entry) => sum + entry.course.creditHours, 0)
    if (
      !activated.has(offering.course._id) &&
      data.allowance != null &&
      baseHours + offering.course.creditHours > data.allowance
    )
      return 'Extra hours must be activated for this course'
    return null
  }
  const add = (offering) => {
    if (!editable) return
    const reason = additionReason(offering)
    if (reason) {
      toast.error(reason)
      return
    }
    setEntries((previous) => [
      ...previous,
      {
        course: offering.course,
        offering: offering._id,
        slots: [],
        isMandatory: false,
        extraHoursRequest: offering.extraHoursRequest,
      },
    ])
    toast('Course added to unsaved draft')
  }

  function reload() {
    setData(null)
    setEntries([])
    setError('')
    setSaveError('')
    setRetry((value) => value + 1)
  }

  async function save() {
    if (!editable) return
    setSaving(true)
    setSaveError('')
    try {
      const { data: saved } = await api.put(`/schedule-builder/students/${studentId}/draft`, {
        term: data.term._id,
        revision: data.revision,
        optionalOfferingIds: optionalIds(entries),
      })
      setData(saved)
      setEntries(saved.schedule.entries)
      toast.success('Draft schedule saved')
    } catch (failure) {
      const message = getErrorMessage(failure, 'Could not save draft')
      setSaveError(message)
      toast.error(message)
    } finally {
      setSaving(false)
    }
  }

  const selectedColumns = [
    ...courseColumns,
    {
      id: 'kind',
      header: 'Selection',
      accessorFn: (entry) => (entry.isMandatory ? 'Mandatory' : 'Non-mandatory'),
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
        const reason = additionReason(row.original)
        return (
          <div className="flex flex-col gap-1">
            <Button
              variant="outline"
              disabled={!editable || Boolean(reason)}
              onClick={() => add(row.original)}
            >
              Add course
            </Button>
            {reason && <span className="text-xs text-muted-foreground">{reason}</span>}
          </div>
        )
      },
    },
  ]

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Schedule builder"
        actions={
          data?.schedule && (
            <Button variant="outline" asChild>
              <Link to={`/students/${studentId}/slot-assignment`}>Assign slots</Link>
            </Button>
          )
        }
        breadcrumbs={[
          {
            label: user.role === ROLES.ADVISOR ? 'Advising students' : 'Students',
            to: user.role === ROLES.ADVISOR ? '/advising-students' : '/students',
          },
          { label: 'Schedule builder', to: '/schedule-builder' },
          { label: 'Student workspace', to: `/students/${studentId}` },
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
          {data.additionBlockedReason && (
            <p role="status" className="rounded-lg bg-warning p-4 text-sm text-warning-foreground">
              {data.additionBlockedReason}
            </p>
          )}
          {saveError && (
            <p role="alert" className="text-sm text-danger-foreground">
              {saveError}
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
                        ? `Saved ${new Date(data.schedule.updatedAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}`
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
                  <Button
                    variant="outline"
                    disabled={saving}
                    onClick={() => (dirty ? setReloadDialog(true) : reload())}
                  >
                    Reload draft
                  </Button>
                  <Button disabled={!editable} onClick={save}>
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
              {data.allowanceNote && (
                <p className="text-sm text-muted-foreground">{data.allowanceNote}</p>
              )}
              <p className="text-sm text-muted-foreground">
                Only paid or confirmed deferred extra hours are active. Course additions are checked
                again when you save. Slots may be assigned later.
              </p>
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
                      description:
                        'No additional published offerings meet this student’s prerequisites, season and semester progression.',
                    }}
                  />
                </TabsContent>
              </Tabs>
            </>
          )}
        </>
      )}
      {data?.schedule && (
        <ScheduleProcessingPanel
          key={data.revision}
          studentId={studentId}
          termId={data.term._id}
          hasUnsavedChanges={dirty || saving}
          onChanged={reload}
        />
      )}
      <ConfirmDialog
        open={Boolean(remove)}
        onOpenChange={(open) => !open && setRemove(null)}
        title={`Remove ${remove?.course.code ?? 'course'}?`}
        description="The non-mandatory course will be removed. Saving also releases its assigned lecture, tutorial and lab seats. Any extra-hours request or payment remains on record; removing a course does not issue a refund."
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
        open={reloadDialog}
        onOpenChange={setReloadDialog}
        title="Reload and discard changes?"
        description="Your unsaved selections will be replaced by the latest draft from the server."
        confirmLabel="Reload draft"
        destructive
        onConfirm={async () => {
          reload()
          toast('Draft reloaded')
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
