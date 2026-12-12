import { useEffect, useRef, useState } from 'react'
import { Link, useBlocker, useNavigate, useParams, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import ConfirmDialog from '@/components/ConfirmDialog'
import DataTable from '@/components/DataTable'
import EmptyState from '@/components/EmptyState'
import PageHeader from '@/components/PageHeader'
import ScheduleSteps, { StepFooter } from '@/components/ScheduleSteps'
import { stepPath } from '@/lib/schedule-steps'
import StatCard, { StatGroup } from '@/components/StatCard'
import StatusBadge from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ROLES, SCHEDULE_STATUS, SEASON_LABELS } from '@/constants'
import { useAuth } from '@/context/auth-context'
import api, { getErrorMessage } from '@/lib/api'
import { displayedCredits, optionalIds, sameSelection } from './builder-helpers'
import RecoveryPlanWindow from './RecoveryPlanWindow'
import ReopenScheduleBanner from './ReopenScheduleBanner'
import ScheduleProcessingPanel from '@/pages/schedule-processing/ScheduleProcessingPanel'
import MandatoryCourses from '@/pages/student-workspace/MandatoryCourses'
import SchedulingPreferences from '@/pages/student-workspace/SchedulingPreferences'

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
  // ?step= picks the card (1 mandatory, 2 other, 4 review); changing it keeps the state.
  const step = search.get('step') ?? 'mandatory'
  return (
    <Builder key={`${id}:${term}:${user._id}`} studentId={id} term={term} user={user} step={step} />
  )
}

function Builder({ studentId, term, user, step }) {
  const [data, setData] = useState(null)
  const [entries, setEntries] = useState([])
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [saving, setSaving] = useState(false)
  const [remove, setRemove] = useState(null)
  const [discard, setDiscard] = useState(false)
  const [saveError, setSaveError] = useState('')
  // Cards: 1 mandatory courses (skipped when there are none), 2 other courses, then
  // 3 Groups & times on the slot-assignment page, and 4 student review here.
  const [hasMandatory, setHasMandatory] = useState(true)
  const [continueTo, setContinueTo] = useState(false)
  const navigate = useNavigate()
  const termId = data?.term._id ?? (term || undefined)
  const goTo = (key) => navigate(stepPath(studentId, key, termId))
  const card = !data?.schedule
    ? 'create'
    : step === 'review'
      ? 'review'
      : step === 'other' || !hasMandatory
        ? 'other'
        : 'mandatory'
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
    if (!editable) return false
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
      return true
    } catch (failure) {
      const message = getErrorMessage(failure, 'Could not save draft')
      setSaveError(message)
      toast.error(message)
      return false
    } finally {
      setSaving(false)
    }
  }

  const groupsPath = stepPath(studentId, 'groups', termId)
  // Leave for Groups & times once the save has rendered (so the unsaved-changes
  // blocker sees the saved state).
  useEffect(() => {
    if (continueTo && !dirty && !saving) navigate(groupsPath)
  }, [continueTo, dirty, saving, navigate, groupsPath])

  async function continueToGroups() {
    if (!dirty) return navigate(groupsPath)
    if (await save()) setContinueTo(true)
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
      <ScheduleSteps
        studentId={studentId}
        current={card === 'create' ? 'mandatory' : card}
        termId={termId}
      />
      {data && <TermPicker studentId={studentId} term={data.term} />}
      {/* Stays mounted while the builder reloads, so an open window stays open. */}
      {termId && (
        <RecoveryPlanWindow
          studentId={studentId}
          termId={termId}
          courseIds={entries.map((entry) => entry.course._id)}
        />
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
          {data.schedule && data.schedule.status !== SCHEDULE_STATUS.DRAFT ? (
            <ReopenScheduleBanner
              studentId={studentId}
              termId={termId}
              status={data.schedule.status}
              onReopened={reload}
            />
          ) : (
            data.schedule &&
            !data.editable && (
              <p
                role="status"
                className="rounded-lg bg-warning p-4 text-sm text-warning-foreground"
              >
                {data.blockedReason}
              </p>
            )
          )}
          {data.schedule && (step === 'other' || !hasMandatory) && data.additionBlockedReason && (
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
            <section
              aria-label="Create draft"
              className="flex flex-col gap-4 rounded-xl border bg-card p-5"
            >
              <CreateDraft studentId={studentId} termId={data.term._id} onCreated={reload} />
              {/* Req 62: preferences can be seen while the draft is created. */}
              <PreferencesToggle studentId={studentId} termId={data.term._id} />
            </section>
          ) : card === 'review' ? (
            <div className="flex flex-col gap-4">
              <ScheduleProcessingPanel
                key={data.revision}
                studentId={studentId}
                termId={data.term._id}
                hasUnsavedChanges={dirty || saving}
                onChanged={reload}
              />
              <StepFooter back={{ label: 'Back: Groups & times', to: groupsPath }}>
                <p className="max-w-sm text-sm text-muted-foreground">
                  When there are no issues left, press Ready for student review to send the schedule
                  to the student.
                </p>
              </StepFooter>
            </div>
          ) : card === 'mandatory' ? (
            // Req 63 (Mohy): mandatory courses first. A save changes the draft on the
            // server, so the builder reloads after it.
            <MandatoryCourses
              key={`${data.schedule._id}:${data.revision ?? ''}`}
              studentId={studentId}
              termId={data.term._id}
              onSaved={reload}
              onNext={() => goTo('other')}
              onEmpty={() => setHasMandatory(false)}
            />
          ) : (
            <section
              aria-label="Other courses"
              className="flex flex-col gap-5 rounded-xl border bg-card p-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex flex-col gap-1">
                  <h2 className="font-display text-lg">Other courses</h2>
                  <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                    <StatusBadge status={data.schedule.status} />
                    <span aria-live="polite">
                      {dirty
                        ? 'Unsaved changes'
                        : data.schedule.updatedAt
                          ? `Saved ${new Date(data.schedule.updatedAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}`
                          : 'No saved changes'}
                    </span>
                  </p>
                </div>
                {dirty && (
                  <Button variant="outline" disabled={saving} onClick={() => setDiscard(true)}>
                    Undo changes
                  </Button>
                )}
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
              <Tabs defaultValue="available">
                <TabsList>
                  <TabsTrigger value="available">
                    Available courses ({available.length})
                  </TabsTrigger>
                  <TabsTrigger value="selected">Selected courses ({entries.length})</TabsTrigger>
                </TabsList>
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
              </Tabs>
              <StepFooter
                back={
                  hasMandatory && {
                    label: 'Back: Mandatory courses',
                    onClick: () => goTo('mandatory'),
                    disabled: dirty || saving,
                    note: dirty ? 'Save or undo your changes first' : undefined,
                  }
                }
                next={{
                  label: saving ? 'Saving…' : dirty ? 'Save and continue' : 'Next: Groups & times',
                  onClick: continueToGroups,
                  disabled: saving,
                }}
              />
            </section>
          )}
        </>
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

// No draft yet: create it here (the same action as the Student Workspace's Schedule
// tab, req 62), so building a schedule starts and continues on this page. The server
// says whether it's allowed, and why not.
function CreateDraft({ studentId, termId, onCreated }) {
  const [check, setCheck] = useState(null)
  const [creating, setCreating] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    api
      .get(`/students/${studentId}/draft-schedule`, {
        params: { term: termId },
        signal: controller.signal,
      })
      .then(({ data }) => !controller.signal.aborted && setCheck(data.canCreate))
      .catch(
        (err) =>
          !controller.signal.aborted &&
          setCheck({ allowed: false, reason: getErrorMessage(err, 'Could not check the draft') }),
      )
    return () => controller.abort()
  }, [studentId, termId])

  async function create() {
    setCreating(true)
    try {
      const { message } = await api.post(`/students/${studentId}/draft-schedule`, {
        term: termId,
      })
      toast.success(message || 'Draft schedule created')
      onCreated()
    } catch (err) {
      toast.error(getErrorMessage(err, 'Could not create the draft schedule'))
    } finally {
      setCreating(false)
    }
  }

  return (
    <EmptyState
      title="No draft schedule yet"
      description={
        check && !check.allowed && check.reason
          ? check.reason
          : 'Create the student’s draft for this term, then choose their courses here.'
      }
      action={
        <Button onClick={create} disabled={!check?.allowed || creating}>
          {creating ? 'Creating draft…' : 'Create draft'}
        </Button>
      }
    />
  )
}

// Which semester this schedule is for. Lists the semesters that haven't ended (plus the
// one shown); choosing one reloads the builder for it. Leaving with unsaved changes asks
// first (the page's blocker).
function TermPicker({ studentId, term }) {
  const navigate = useNavigate()
  const [terms, setTerms] = useState(null)

  useEffect(() => {
    const controller = new AbortController()
    api
      .get('/schedule-builder/students', { signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return
        const now = Date.now()
        setTerms(
          data.terms
            .filter((item) => new Date(item.termEnd).getTime() >= now)
            .sort((a, b) => new Date(a.termStart) - new Date(b.termStart))
            .map((item) => ({ ...item, started: new Date(item.termStart).getTime() <= now })),
        )
      })
      .catch(() => {})
    return () => controller.abort()
  }, [])

  const choices = [...(terms ?? [])]
  if (!choices.some((item) => String(item._id) === String(term._id))) choices.unshift(term)
  const label = (item) =>
    `${SEASON_LABELS[item.season]} ${item.academicYear}${item.started ? ' (started)' : ''}`

  return (
    <div className="flex max-w-sm flex-col gap-2">
      <Label htmlFor="builder-semester">Semester</Label>
      <Select
        value={String(term._id)}
        onValueChange={(value) => navigate(`/students/${studentId}/schedule-builder?term=${value}`)}
      >
        <SelectTrigger id="builder-semester">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {choices.map((item) => (
            <SelectItem key={item._id} value={String(item._id)}>
              {label(item)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

// Hidden until asked for: preferences matter most on Groups & times, but req 62 says
// they can be seen while the draft is created.
function PreferencesToggle({ studentId, termId }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="flex flex-col gap-3">
      <Button
        variant="outline"
        className="self-start"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {open ? 'Hide student preferences' : 'Show student preferences'}
      </Button>
      {open && <SchedulingPreferences studentId={studentId} termId={termId} />}
    </div>
  )
}
