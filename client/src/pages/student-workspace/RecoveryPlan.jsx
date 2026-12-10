import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { useFormState } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import ConfirmDialog from '@/components/ConfirmDialog'
import DataTable from '@/components/DataTable'
import EmptyState from '@/components/EmptyState'
import { FormError } from '@/components/form/FormDialog'
import FormField from '@/components/form/FormField'
import FormSheet from '@/components/form/FormSheet'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { GRADE_SCALE, RECOVERY_PLAN_STATUS } from '@/constants'
import api, { getErrorMessage } from '@/lib/api'
import {
  PlanCard,
  PlanCourses,
  PlanHistory,
  PlanStatusBadge,
  PlanSummary,
} from './RecoveryPlanParts'
import {
  OPEN_STATUSES,
  currentPlan,
  formatGpa,
  gradeLabel,
  percentLabel,
  termLabel,
} from './recovery-plan-format'

// Owner: Mohy (MS3 Recovery). The Advisor's Recovery plan tab in the Student
// Workspace: create and edit a draft, enter mid-term grades once the student accepts,
// cancel or complete. Every rule is on the server; the plan's can* flags and
// blockedReasons say what's allowed and why not.

const DEFAULT_TARGET_GRADE = 2.0
const NOTE_MAX = 2000
const CANCEL_REASON_MAX = 500

const schema = z.object({
  targetGpa: z.string().trim().min(1, 'Enter a target GPA'),
  maxCreditHours: z.string().trim().min(1, 'Enter the hour limit'),
  courses: z
    .array(z.object({ course: z.string(), isRetake: z.boolean(), targetGrade: z.number() }))
    .min(1, 'Choose at least one course'),
  note: z.string().max(NOTE_MAX, `Keep the note to ${NOTE_MAX} characters`),
})

const emptyForm = { targetGpa: '', maxCreditHours: '', courses: [], note: '' }
const formFromPlan = (plan) => ({
  targetGpa: String(plan.targetGpa),
  maxCreditHours: String(plan.maxCreditHours),
  courses: plan.courses.map((entry) => ({
    course: entry.course._id,
    isRetake: entry.isRetake,
    targetGrade: entry.targetGrade,
  })),
  note: plan.note ?? '',
})
const toBody = (values) => ({
  targetGpa: Number(values.targetGpa),
  maxCreditHours: Number(values.maxCreditHours),
  courses: values.courses,
  note: values.note,
})

const PLAN_RULES = (allowance) =>
  `A target GPA below 3.70, an hour limit within the probation allowance${
    allowance != null ? ` (${allowance} hours)` : ''
  } and a target grade per course.`

const historyColumns = [
  {
    accessorKey: 'reference',
    header: 'Reference',
    cell: ({ getValue }) => <span className="font-mono">{getValue()}</span>,
  },
  { id: 'term', header: 'Term', accessorFn: (plan) => termLabel(plan.term) },
  {
    accessorKey: 'status',
    header: 'Status',
    cell: ({ getValue }) => <PlanStatusBadge status={getValue()} />,
  },
  {
    accessorKey: 'projectedGpa',
    header: 'Projected GPA',
    cell: ({ getValue }) => formatGpa(getValue()),
  },
]

export default function RecoveryPlan({ studentId }) {
  const [plans, setPlans] = useState(null)
  const [options, setOptions] = useState(null)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const [formMode, setFormMode] = useState(null)

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    Promise.all([
      api.get(`/students/${studentId}/recovery-plans`, { signal }),
      api.get(`/students/${studentId}/recovery-plans/options`, { signal }),
    ])
      .then(([list, choices]) => {
        if (signal.aborted) return
        setPlans(list.data)
        setOptions(choices.data)
      })
      .catch((err) => {
        if (signal.aborted) return
        const message = getErrorMessage(err, 'Could not load the recovery plan')
        setError(message)
        toast.error(message)
      })
    return () => controller.abort()
  }, [studentId, reload])

  const refresh = () => {
    setError('')
    setReload((value) => value + 1)
  }

  if (error) {
    return (
      <div role="alert">
        <EmptyState
          title="Could not load the recovery plan"
          description={error}
          action={
            <Button variant="outline" onClick={refresh}>
              Try again
            </Button>
          }
        />
      </div>
    )
  }
  if (!plans || !options) return <Skeleton className="h-64 w-full" />

  const plan = currentPlan(plans)
  const earlier = plans.filter((entry) => entry._id !== plan?._id)
  const createButton = (
    <Button disabled={!options.canCreate} onClick={() => setFormMode('create')}>
      Create plan
    </Button>
  )

  const createReasons =
    !options.canCreate && options.createBlockedReason ? [options.createBlockedReason] : []

  return (
    <div className="space-y-6">
      {plan ? (
        <PlanDetails
          key={`${plan._id}:${plan.updatedAt}`}
          plan={plan}
          onChanged={refresh}
          onEdit={() => setFormMode('edit')}
          createButton={createButton}
          createReasons={createReasons}
          scale={options.midtermScale}
          range={options.midtermRange}
        />
      ) : (
        <PlanCard
          label="Recovery plan"
          title="Recovery plan"
          description={PLAN_RULES(options.allowance)}
          actions={createButton}
          reasons={createReasons}
        >
          <EmptyState
            title="No recovery plan"
            description={
              options.canCreate
                ? 'Create a recovery plan for this student.'
                : 'A plan can be created once the reason above no longer applies.'
            }
          />
        </PlanCard>
      )}

      {earlier.length > 0 && (
        <PlanCard label="Earlier plans" title="Earlier plans">
          <DataTable
            columns={historyColumns}
            data={earlier}
            searchable={false}
            emptyState={{ title: 'No earlier plans' }}
          />
        </PlanCard>
      )}

      <FormSheet
        open={Boolean(formMode)}
        onOpenChange={(open) => !open && setFormMode(null)}
        title={formMode === 'edit' ? `Edit ${plan?.reference ?? 'plan'}` : 'Create recovery plan'}
        description={`${PLAN_RULES(options.allowance)} The student is notified and accepts it before mid-term grades are entered.`}
        schema={schema}
        defaultValues={formMode === 'edit' && plan ? formFromPlan(plan) : emptyForm}
        submitLabel={formMode === 'edit' ? 'Save changes' : 'Create plan'}
        successMessage={formMode === 'edit' ? 'Recovery plan updated' : 'Recovery plan created'}
        onSubmit={async (values) => {
          if (formMode === 'edit') {
            await api.patch(`/students/recovery-plans/${plan._id}`, toBody(values))
          } else {
            await api.post(`/students/${studentId}/recovery-plans`, toBody(values))
          }
          refresh()
        }}
      >
        {(form) => (
          <>
            <FormErrorSummary form={form} />
            <FormField
              form={form}
              name="targetGpa"
              label="Target GPA"
              description={`From ${options.targetGpa.min.toFixed(2)}, below ${options.targetGpa.below.toFixed(2)}. Lower is better.`}
            >
              {(field) => <Input type="number" step="0.01" inputMode="decimal" {...field} />}
            </FormField>
            <FormField
              form={form}
              name="maxCreditHours"
              label="Hour limit"
              description={
                options.allowance != null
                  ? `At most the probation allowance of ${options.allowance} hours.`
                  : undefined
              }
            >
              {(field) => <Input type="number" step="1" inputMode="numeric" {...field} />}
            </FormField>
            <FormField form={form} name="courses" label="Courses">
              {(field) => (
                <CourseChooser
                  value={field.value}
                  onChange={field.onChange}
                  choices={options.courses}
                  savedCourses={
                    formMode === 'edit' && plan ? plan.courses.map((entry) => entry.course) : []
                  }
                />
              )}
            </FormField>
            <FormField form={form} name="note" label="Note">
              {(field) => <Textarea rows={3} {...field} />}
            </FormField>
          </>
        )}
      </FormSheet>
    </div>
  )
}

// Every problem with the form (the client's checks and the server's field errors, such
// as an unreachable target), listed at the top of the panel and scrolled into view,
// so nothing hides under the long course list.
function FormErrorSummary({ form }) {
  const { errors, submitCount } = useFormState({ control: form.control })
  const ref = useRef(null)
  const messages = [
    ...new Set(
      Object.values(errors)
        .map((error) => error?.message ?? error?.root?.message)
        .filter(Boolean),
    ),
  ]
  const key = messages.join('|')
  useEffect(() => {
    if (key) ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [key, submitCount])
  if (!messages.length) return null
  return (
    <div ref={ref} className="space-y-2">
      {messages.map((message) => (
        <FormError key={message} message={message} />
      ))}
    </div>
  )
}

// Courses grouped as the server offers them: failed (retake), in progress, addable.
function CourseChooser({ value, onChange, choices, savedCourses = [] }) {
  const [removing, setRemoving] = useState(null)
  const offered = new Set(
    [...choices.retakes, ...choices.current, ...choices.addable].map((course) => course._id),
  )
  // Saved plan courses the form no longer offers (finished, dropped or out of range):
  // shown so the Advisor can see and remove them before saving.
  const others = savedCourses.filter(
    (course) => !offered.has(course._id) && value.some((entry) => entry.course === course._id),
  )
  const groups = [
    { title: 'Failed courses', items: choices.retakes, retake: true },
    { title: 'Current courses', items: choices.current, retake: false },
    { title: 'Courses that can be added', items: choices.addable, retake: false },
  ].filter((group) => group.items.length > 0)
  const byId = new Map(value.map((entry) => [entry.course, entry]))
  const update = (courseId, patch) =>
    onChange(value.map((entry) => (entry.course === courseId ? { ...entry, ...patch } : entry)))
  const remove = (courseId) => onChange(value.filter((entry) => entry.course !== courseId))
  // Unchecking loses the target grade and retake choice, so it asks first.
  const toggle = (course, retake, checked) =>
    checked
      ? onChange([
          ...value,
          { course: course._id, isRetake: retake, targetGrade: DEFAULT_TARGET_GRADE },
        ])
      : setRemoving(course)
  const confirmRemove = (
    <ConfirmDialog
      open={Boolean(removing)}
      onOpenChange={(open) => !open && setRemoving(null)}
      title={`Remove ${removing?.code ?? 'this course'} from the plan?`}
      description="Its target grade and retake choice are cleared. Nothing is saved until you save the plan."
      confirmLabel="Remove course"
      destructive
      onConfirm={() => {
        remove(removing._id)
        toast.success(`${removing.code} removed from the plan`)
        setRemoving(null)
      }}
    />
  )

  if (!groups.length && !others.length) {
    return <p className="text-sm text-muted-foreground">No courses can be planned.</p>
  }
  return (
    <div className="space-y-4">
      {others.length > 0 && (
        <fieldset className="space-y-2">
          <legend className="text-xs text-muted-foreground">
            Plan courses that can no longer be planned
          </legend>
          {others.map((course) => (
            <div
              key={course._id}
              className="flex flex-wrap items-center gap-3 rounded-lg border border-destructive/40 p-3"
            >
              <span className="min-w-0 flex-1 text-sm">
                <span className="font-mono">{course.code}</span>
                <span className="text-muted-foreground">
                  {' '}
                  is already finished, dropped or out of range. Remove it to save the plan.
                </span>
              </span>
              <Button type="button" variant="outline" size="sm" onClick={() => setRemoving(course)}>
                Remove
              </Button>
            </div>
          ))}
        </fieldset>
      )}
      {groups.map((group) => (
        <fieldset key={group.title} className="space-y-2">
          <legend className="text-xs text-muted-foreground">{group.title}</legend>
          {group.items.map((course) => {
            const entry = byId.get(course._id)
            const checkboxId = `plan-course-${course._id}`
            return (
              <div
                key={course._id}
                className="flex flex-wrap items-center gap-3 rounded-lg border p-3"
              >
                <Checkbox
                  id={checkboxId}
                  checked={Boolean(entry)}
                  onCheckedChange={(checked) => toggle(course, group.retake, checked === true)}
                />
                <Label htmlFor={checkboxId} className="min-w-0 flex-1 font-normal">
                  <span className="font-mono">{course.code}</span>
                  <span className="text-muted-foreground">
                    {course.name ? ` ${course.name}` : ''} · {course.creditHours} hours
                  </span>
                </Label>
                {entry && (
                  <>
                    <div className="flex items-center gap-2">
                      <Checkbox
                        id={`${checkboxId}-retake`}
                        checked={entry.isRetake}
                        onCheckedChange={(checked) =>
                          update(course._id, { isRetake: checked === true })
                        }
                      />
                      <Label htmlFor={`${checkboxId}-retake`} className="font-normal">
                        Retake
                      </Label>
                    </div>
                    <Select
                      value={String(entry.targetGrade)}
                      onValueChange={(grade) => update(course._id, { targetGrade: Number(grade) })}
                    >
                      <SelectTrigger
                        className="w-32"
                        aria-label={`Target grade for ${course.code}`}
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {GRADE_SCALE.map((grade) => (
                          <SelectItem key={grade.value} value={String(grade.value)}>
                            {gradeLabel(grade.value)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </>
                )}
              </div>
            )
          })}
        </fieldset>
      ))}
      {confirmRemove}
    </div>
  )
}

// Mid-term marks being typed, shared with the table's input cells through context so
// the cell component keeps its identity and the input keeps focus while typing.
const MarksContext = createContext(null)

const markIssue = (value, range) => {
  if (value === '') return null
  const number = Number(value)
  return Number.isFinite(number) && number >= range.min && number <= range.max
    ? null
    : `Enter ${range.min}–${range.max}`
}

function MidtermMarkCell({ row }) {
  const { marks, setMark, scale, range } = useContext(MarksContext)
  const entry = row.original
  const id = entry.course._id
  const value = marks[id] ?? ''
  const issue = markIssue(value, range)
  let hint = 'Not entered'
  if (issue) hint = issue
  else if (value !== '') hint = percentLabel(Number(value), scale)
  else if (entry.midtermGrade != null) hint = `Saved: ${gradeLabel(entry.midtermGrade)}`
  return (
    <div className="flex items-center gap-2">
      <Input
        type="number"
        inputMode="decimal"
        min={range.min}
        max={range.max}
        step="0.1"
        className="w-24"
        aria-label={`Mid-term percentage for ${entry.course.code}`}
        aria-invalid={Boolean(issue)}
        value={value}
        onChange={(event) => setMark(id, event.target.value)}
      />
      <span
        className={
          issue
            ? 'text-sm whitespace-nowrap text-destructive'
            : 'text-sm whitespace-nowrap text-muted-foreground'
        }
      >
        {hint}
      </span>
    </div>
  )
}

// Which blocked reasons matter for this status (an active plan's "can't edit" is noise).
const RELEVANT_ACTIONS = {
  [RECOVERY_PLAN_STATUS.DRAFT]: ['edit', 'complete'],
  [RECOVERY_PLAN_STATUS.ACTIVE]: ['midterm', 'cancel', 'complete'],
}

function PlanDetails({ plan, scale, range, onChanged, onEdit, createButton, createReasons }) {
  const initialMarks = () =>
    Object.fromEntries(
      plan.courses.map((entry) => [
        entry.course._id,
        entry.midtermPercentage == null ? '' : String(entry.midtermPercentage),
      ]),
    )
  const [marks, setMarks] = useState(initialMarks)
  const [saving, setSaving] = useState(false)
  const [cancelReason, setCancelReason] = useState('')
  const [confirm, setConfirm] = useState(null)

  const saved = initialMarks()
  const changed = Object.keys(marks).filter((id) => marks[id] !== saved[id])
  const invalid = Object.values(marks).some((value) => markIssue(value, range))
  const open = OPEN_STATUSES.includes(plan.status)
  const reasons = [
    ...new Set(
      (RELEVANT_ACTIONS[plan.status] ?? [])
        .map((action) => plan.blockedReasons?.[action])
        .filter(Boolean),
    ),
  ]
  const setMark = (id, value) => setMarks((current) => ({ ...current, [id]: value }))

  const saveGrades = async () => {
    setSaving(true)
    try {
      await api.put(`/students/recovery-plans/${plan._id}/midterm-grades`, {
        grades: changed.map((course) => ({
          course,
          percentage: marks[course] === '' ? null : Number(marks[course]),
        })),
      })
      toast.success('Mid-term grades saved')
      onChanged()
    } catch (err) {
      toast.error(getErrorMessage(err, 'Could not save the mid-term grades'))
    } finally {
      setSaving(false)
    }
  }

  const midtermCell = plan.canEnterGrades ? MidtermMarkCell : undefined

  const summaryActions = open ? (
    <>
      {plan.status === RECOVERY_PLAN_STATUS.DRAFT && (
        <Button variant="outline" disabled={!plan.canEdit} onClick={onEdit}>
          Edit plan
        </Button>
      )}
      <Button variant="outline" disabled={!plan.canComplete} onClick={() => setConfirm('complete')}>
        Complete plan
      </Button>
    </>
  ) : (
    createButton
  )

  return (
    <div className="space-y-6">
      <PlanSummary plan={plan} actions={summaryActions} reasons={open ? reasons : createReasons} />

      <PlanCard
        label="Courses"
        title="Courses"
        description={
          plan.canEnterGrades
            ? 'Enter each course’s mid-term mark as a percentage; it converts to the GUC grade. Courses without one count at their target grade.'
            : 'Target grades are final-grade targets. Mid-term grades are entered once the plan is active.'
        }
        actions={
          plan.canEnterGrades && (
            <Button disabled={!changed.length || invalid || saving} onClick={saveGrades}>
              Save mid-term grades
            </Button>
          )
        }
      >
        <MarksContext.Provider value={{ marks, setMark, scale, range }}>
          <PlanCourses plan={plan} midtermCell={midtermCell} />
        </MarksContext.Provider>
      </PlanCard>

      {plan.canCancel && (
        <PlanCard
          label="Cancel plan"
          title="Cancel plan"
          description="The plan stops and can't be reopened. The reason is kept in its history."
          actions={
            <Button
              variant="destructive"
              disabled={!cancelReason.trim()}
              onClick={() => setConfirm('cancel')}
            >
              Cancel plan
            </Button>
          }
          reasons={cancelReason.trim() ? [] : ['A reason is required to cancel']}
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="recovery-cancel-reason">Reason</Label>
            <Textarea
              id="recovery-cancel-reason"
              rows={2}
              maxLength={CANCEL_REASON_MAX}
              value={cancelReason}
              onChange={(event) => setCancelReason(event.target.value)}
            />
          </div>
        </PlanCard>
      )}

      <PlanHistory plan={plan} />

      <ConfirmDialog
        open={confirm === 'cancel'}
        onOpenChange={(next) => !next && setConfirm(null)}
        title={`Cancel ${plan.reference}?`}
        description={`The plan stops and can't be reopened. Reason: ${cancelReason.trim()}`}
        confirmLabel="Cancel plan"
        destructive
        successMessage="Recovery plan cancelled"
        onConfirm={async () => {
          await api.post(`/students/recovery-plans/${plan._id}/cancel`, {
            cancelReason: cancelReason.trim(),
          })
          onChanged()
        }}
      />
      <ConfirmDialog
        open={confirm === 'complete'}
        onOpenChange={(next) => !next && setConfirm(null)}
        title={`Complete ${plan.reference}?`}
        description="The plan is closed as completed. Mid-term grades can't be changed afterwards."
        confirmLabel="Complete plan"
        successMessage="Recovery plan completed"
        onConfirm={async () => {
          await api.post(`/students/recovery-plans/${plan._id}/complete`)
          onChanged()
        }}
      />
    </div>
  )
}
