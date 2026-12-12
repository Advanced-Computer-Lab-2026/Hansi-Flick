import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { useFormState, useWatch } from 'react-hook-form'
import { Link, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { z } from 'zod'
import ConfirmDialog from '@/components/ConfirmDialog'
import DataTable from '@/components/DataTable'
import EmptyState from '@/components/EmptyState'
import StatCard, { StatGroup } from '@/components/StatCard'
import StatusBadge from '@/components/StatusBadge'
import FormDialog, { FormError } from '@/components/form/FormDialog'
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
  PlanPicker,
} from './RecoveryPlanParts'
import RecoverySuggestions from './RecoverySuggestions'
import {
  OPEN_STATUSES,
  openPlans,
  shownPlan,
  formatGpa,
  gradeLabel,
  notTaughtReason,
  percentLabel,
  termLabel,
  planTitle,
} from './recovery-plan-format'

// Owner: Mohy (MS3 Recovery). The Advisor's Recovery plan tab in the Student
// Workspace: create and edit a draft, enter mid-term grades once the student accepts,
// cancel or complete. Every rule is on the server; the plan's can* flags and
// blockedReasons say what's allowed and why not.

const DEFAULT_TARGET_GRADE = 2.0
// Wait this long after the last change before asking the server for the projected GPA.
const PROJECT_DELAY_MS = 300
const NOTE_MAX = 2000
const NAME_MAX = 80
const CANCEL_REASON_MAX = 500

const schema = z.object({
  // Both are filled from the live totals above the course list, never typed.
  targetGpa: z.string().trim().min(1, 'Wait for the projected GPA, or fix the courses'),
  maxCreditHours: z.string().trim().min(1, 'Choose at least one course'),
  courses: z
    .array(z.object({ course: z.string(), isRetake: z.boolean(), targetGrade: z.number() }))
    .min(1, 'Choose at least one course'),
  name: z.string().trim().max(NAME_MAX, `Keep the name to ${NAME_MAX} characters`),
  note: z.string().max(NOTE_MAX, `Keep the note to ${NOTE_MAX} characters`),
  // Chosen when creating; an existing plan keeps its term.
  term: z.string().optional(),
})

const cancelSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(1, 'Give a reason for cancelling')
    .max(CANCEL_REASON_MAX, `Keep the reason to ${CANCEL_REASON_MAX} characters`),
})

const emptyForm = { targetGpa: '', maxCreditHours: '', courses: [], name: '', note: '' }
const formFromPlan = (plan) => ({
  targetGpa: String(plan.targetGpa),
  maxCreditHours: String(plan.maxCreditHours),
  courses: plan.courses.map((entry) => ({
    course: entry.course._id,
    isRetake: entry.isRetake,
    targetGrade: entry.targetGrade,
  })),
  name: plan.name ?? '',
  note: plan.note ?? '',
  term: plan.term?._id ?? plan.term ?? '',
})
const toBody = (values, { withTerm = false } = {}) => ({
  targetGpa: Number(values.targetGpa),
  maxCreditHours: Number(values.maxCreditHours),
  courses: values.courses,
  name: values.name,
  note: values.note,
  ...(withTerm && values.term ? { term: values.term } : {}),
})

const PURPOSE =
  'Official course and grade targets for a student on probation. The student accepts it, and mid-term grades are tracked against it.'

const PLAN_RULES = (allowance) =>
  `A target GPA below 3.70, an hour limit within the probation allowance${
    allowance != null ? ` (${allowance} hours)` : ''
  } and a target grade per course.`

const historyColumns = [
  {
    accessorKey: 'reference',
    header: 'Plan',
    cell: ({ row }) => (
      <span className={row.original.name ? undefined : 'font-mono'}>{planTitle(row.original)}</span>
    ),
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
  // ?planTerm=<id> (from the schedule builder) opens the create form for that semester.
  const [searchParams] = useSearchParams()
  const planTerm = searchParams.get('planTerm')
  const [formMode, setFormMode] = useState(planTerm ? 'create' : null)
  // Which open plan is shown when the student has one per semester.
  const [chosenId, setChosenId] = useState(null)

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

  const plan = shownPlan(plans, chosenId)
  const open = openPlans(plans)
  // Closed plans; the other open plans are reached with the picker.
  const earlier = plans.filter(
    (entry) => entry._id !== plan?._id && !open.some((item) => item._id === entry._id),
  )
  // A new plan defaults to the first semester without an open plan.
  const freeTerm =
    options.terms?.find((term) => term._id === planTerm && !term.hasOpenPlan) ??
    options.terms?.find((term) => !term.hasOpenPlan)
  const createButton = (
    <Button disabled={!options.canCreate} onClick={() => setFormMode('create')}>
      Create plan
    </Button>
  )

  const createReasons =
    !options.canCreate && options.createBlockedReason ? [options.createBlockedReason] : []

  return (
    <div className="space-y-6">
      <PlanPicker plans={open} value={plan?._id} onChange={setChosenId} />
      {plan ? (
        <PlanDetails
          key={`${plan._id}:${plan.updatedAt}`}
          plan={plan}
          onChanged={refresh}
          onEdit={() => setFormMode('edit')}
          createButton={createButton}
          createReasons={createReasons}
          earlier={earlier}
          scale={options.midtermScale}
          range={options.midtermRange}
        />
      ) : (
        <PlanCard
          label="Recovery plan"
          title="Recovery plan"
          description={`${PURPOSE} ${PLAN_RULES(options.allowance)}`}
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

      <FormSheet
        open={formMode === 'edit' || (formMode === 'create' && options.canCreate)}
        onOpenChange={(open) => !open && setFormMode(null)}
        title={formMode === 'edit' ? `Edit ${planTitle(plan)}` : 'Create recovery plan'}
        description={`Choose courses and a target grade for each. The hour limit and target GPA follow from them${
          options.allowance != null ? `: at most ${options.allowance} hours` : ''
        }, and a GPA below ${options.targetGpa.below.toFixed(2)}. The student is notified and accepts it before mid-term grades are entered.`}
        schema={schema}
        defaultValues={
          formMode === 'edit' && plan
            ? formFromPlan(plan)
            : { ...emptyForm, term: freeTerm?._id ?? '' }
        }
        submitLabel={formMode === 'edit' ? 'Save changes' : 'Create plan'}
        successMessage={formMode === 'edit' ? 'Recovery plan updated' : 'Recovery plan created'}
        onSubmit={async (values) => {
          if (formMode === 'edit') {
            await api.patch(
              `/students/recovery-plans/${plan._id}`,
              toBody(values, { withTerm: true }),
            )
          } else {
            await api.post(
              `/students/${studentId}/recovery-plans`,
              toBody(values, { withTerm: true }),
            )
          }
          refresh()
        }}
      >
        {(form) => (
          <PlanFormBody
            form={form}
            studentId={studentId}
            options={options}
            plan={formMode === 'edit' ? plan : null}
          />
        )}
      </FormSheet>
    </div>
  )
}

// "Suggest a plan" for this form: a chosen suggestion replaces the courses and target
// grades, asking first when some are already chosen.
function SuggestIntoForm({ form, studentId, season }) {
  const [pending, setPending] = useState(null)
  const use = (courses) => {
    form.setValue('courses', courses, {
      shouldDirty: true,
      shouldValidate: form.formState.isSubmitted,
    })
    toast.success('Suggested plan filled in. You can still change it before saving.')
  }
  return (
    <>
      <RecoverySuggestions
        studentId={studentId}
        season={season}
        onUse={(courses) => (form.getValues('courses').length ? setPending(courses) : use(courses))}
      />
      <ConfirmDialog
        open={Boolean(pending)}
        onOpenChange={(open) => !open && setPending(null)}
        title="Replace the chosen courses?"
        description="The courses and target grades you chose are replaced by this plan. Nothing is saved until you save the plan."
        confirmLabel="Use this plan"
        onConfirm={() => {
          use(pending)
          setPending(null)
        }}
      />
    </>
  )
}

// Plan courses → the What-if request body, the same split the server makes when it
// checks the plan (planChanges): retakes, grades for current courses, added courses.
function toProjectionBody(courses, currentIds) {
  const body = { grades: [], retakes: [], add: [], drop: [] }
  for (const entry of courses) {
    const graded = { course: entry.course, grade: entry.targetGrade }
    if (entry.isRetake) body.retakes.push(graded)
    else if (currentIds.has(entry.course)) body.grades.push(graded)
    else {
      body.add.push(entry.course)
      body.grades.push(graded)
    }
  }
  return body
}

// The plan's two totals, worked out live from the chosen courses: credit hours (added up
// here) and the projected GPA (the What-if projection the server checks the plan
// against). They fill the hour limit and target GPA, which the Advisor doesn't type.
function LivePlanTotals({ form, studentId, choices, allowance, gpaBelow, savedCourses }) {
  const courses = useWatch({ control: form.control, name: 'courses' })
  const [projection, setProjection] = useState({ gpa: null, error: '', loading: false })

  const hoursById = new Map(
    [...choices.retakes, ...choices.current, ...choices.addable, ...savedCourses].map((course) => [
      course._id,
      course.creditHours,
    ]),
  )
  const hours = courses.reduce((sum, entry) => sum + (hoursById.get(entry.course) ?? 0), 0)
  const body = JSON.stringify(
    toProjectionBody(courses, new Set(choices.current.map((course) => course._id))),
  )
  const hasCourses = courses.length > 0

  useEffect(() => {
    const controller = new AbortController()
    const timer = setTimeout(() => {
      if (!hasCourses) {
        setProjection({ gpa: null, error: '', loading: false })
        return
      }
      setProjection((previous) => ({ ...previous, loading: true }))
      api
        .post(`/students/${studentId}/what-if`, JSON.parse(body), { signal: controller.signal })
        .then(({ data }) => {
          if (!controller.signal.aborted) {
            setProjection({ gpa: data.projected.gpa, error: '', loading: false })
          }
        })
        .catch((error) => {
          if (controller.signal.aborted) return
          setProjection({
            gpa: null,
            error: getErrorMessage(error, 'Could not work out the projected GPA'),
            loading: false,
          })
        })
    }, PROJECT_DELAY_MS)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [body, hasCourses, studentId])

  const overAllowance = allowance != null && hours > allowance
  const gpaTooHigh = projection.gpa != null && projection.gpa >= gpaBelow
  const gpaReady = !projection.loading && projection.gpa != null && !gpaTooHigh

  // The hidden form values always match what's shown; a stale or invalid total is
  // cleared so the plan can't be saved with it.
  useEffect(() => {
    const validate = form.formState.isSubmitted
    form.setValue('maxCreditHours', hours > 0 ? String(hours) : '', { shouldValidate: validate })
  }, [form, hours])
  useEffect(() => {
    const validate = form.formState.isSubmitted
    form.setValue('targetGpa', gpaReady ? String(projection.gpa) : '', {
      shouldValidate: validate,
    })
  }, [form, gpaReady, projection.gpa])

  const problems = [
    overAllowance && `The courses add up to more than the allowance of ${allowance} hours.`,
    gpaTooHigh &&
      `The projected GPA must be below ${gpaBelow.toFixed(2)}. Choose better target grades or other courses.`,
    projection.error,
  ].filter(Boolean)

  return (
    <div className="sticky top-0 z-10 space-y-2 bg-background pb-2">
      <StatGroup className="grid-cols-2">
        <StatCard
          label="Credit hours"
          value={hours}
          suffix={allowance != null ? `/ ${allowance}` : undefined}
          tone={overAllowance ? 'danger' : 'default'}
        />
        <StatCard
          label="Projected GPA"
          value={
            !hasCourses ? '—' : projection.loading ? 'Working out…' : formatGpa(projection.gpa)
          }
          tone={gpaTooHigh || projection.error ? 'danger' : 'default'}
        />
      </StatGroup>
      {problems.map((problem) => (
        <p key={problem} className="text-sm text-danger-foreground">
          {problem}
        </p>
      ))}
    </div>
  )
}

// The student's schedule for a term (from the schedule builder), or null when unknown.
function useTermSchedule(studentId, termId) {
  const [result, setResult] = useState({ termId: null, data: null })
  useEffect(() => {
    if (!termId) return
    const controller = new AbortController()
    api
      .get(`/schedule-builder/students/${studentId}`, {
        params: { term: termId },
        signal: controller.signal,
      })
      .then(({ data }) => !controller.signal.aborted && setResult({ termId, data }))
      // Not knowing the schedule only hides the hints; the plan itself still works.
      .catch(() => {})
    return () => controller.abort()
  }, [studentId, termId])
  return result.termId === termId ? result.data : null
}

// The form's contents: which term the plan is for (and the student's schedule for it),
// the live totals, suggestions, the courses and a note. A term that hasn't started yet
// offers only retakes and courses to add: the current courses will be over by then.
function PlanFormBody({ form, studentId, options, plan }) {
  const editing = Boolean(plan)
  // A draft can still move to another term; the student accepts it for that term.
  const termId = useWatch({ control: form.control, name: 'term' })
  const termChoice = options.terms?.find((term) => term._id === termId)
  const termName = termLabel(termChoice ?? plan?.term)
  const season = (termChoice ?? plan?.term)?.season
  // An existing plan's term that's no longer offered has started (or ended).
  const started = termChoice ? termChoice.started : true
  const schedule = useTermSchedule(studentId, termId)
  const scheduledIds = schedule?.schedule
    ? new Set(schedule.schedule.entries.map((entry) => entry.course?._id ?? entry.course))
    : null
  const choices = started ? options.courses : { ...options.courses, current: [] }
  const savedCourses = editing ? plan.courses.map((entry) => entry.course) : []

  // Switching term drops the chosen courses it can't have: ones not taught in its
  // season, and the current courses for a term that hasn't started.
  const chooseTerm = (id) => {
    form.setValue('term', id, { shouldDirty: true })
    const next = options.terms.find((term) => term._id === id)
    if (!next) return
    const all = [...options.courses.retakes, ...options.courses.current, ...options.courses.addable]
    const byId = new Map(all.map((course) => [course._id, course]))
    const current = new Set(options.courses.current.map((course) => course._id))
    const kept = form.getValues('courses').filter((entry) => {
      const course = byId.get(entry.course)
      if (!next.started && current.has(entry.course)) return false
      return !course || current.has(entry.course) || !notTaughtReason(course, next.season)
    })
    if (kept.length !== form.getValues('courses').length) {
      form.setValue('courses', kept, { shouldDirty: true })
      toast.success(`Courses not available in ${termLabel(next)} were taken out of the plan`)
    }
  }

  return (
    <>
      <FormErrorSummary form={form} />
      <FormField form={form} name="name" label="Name (optional)">
        {(field) => <Input placeholder="e.g. Spring retakes" maxLength={NAME_MAX} {...field} />}
      </FormField>
      <div className="space-y-2">
        <Label htmlFor="plan-term">For</Label>
        {!termChoice ? (
          <p id="plan-term" className="text-sm">
            {termName}
          </p>
        ) : (
          <Select value={termId} onValueChange={chooseTerm}>
            <SelectTrigger id="plan-term" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {options.terms.map((term) => {
                // One open plan per semester: a term with another open plan can't be chosen.
                const taken = term.hasOpenPlan && term._id !== (plan?.term?._id ?? plan?.term)
                return (
                  <SelectItem key={term._id} value={term._id} disabled={taken}>
                    {termLabel(term)} {term.started ? '(this semester)' : '(next semester)'}
                    {taken && ' · has a plan'}
                  </SelectItem>
                )
              })}
            </SelectContent>
          </Select>
        )}
        <TermScheduleNote
          studentId={studentId}
          termId={termId}
          termName={termName}
          started={started}
          schedule={schedule}
        />
      </div>
      <LivePlanTotals
        form={form}
        studentId={studentId}
        choices={options.courses}
        allowance={options.allowance}
        gpaBelow={options.targetGpa.below}
        savedCourses={savedCourses}
      />
      <SuggestIntoForm form={form} studentId={studentId} season={season} />
      <FormField form={form} name="courses" label="Courses">
        {(field) => (
          <CourseChooser
            value={field.value}
            onChange={field.onChange}
            choices={choices}
            savedCourses={savedCourses}
            scheduledIds={scheduledIds}
            season={season}
          />
        )}
      </FormField>
      <FormField form={form} name="note" label="Note">
        {(field) => <Textarea rows={3} {...field} />}
      </FormField>
    </>
  )
}

// Says whether the student already has a schedule for the plan's term.
function TermScheduleNote({ studentId, termId, termName, started, schedule }) {
  if (!schedule) return null
  const name = schedule.student?.fullName ?? 'The student'
  const entries = schedule.schedule?.entries ?? []
  const codes = entries.map((entry) => entry.course?.code).filter(Boolean)
  const message = schedule.schedule
    ? `${termName} ${started ? 'has already started' : "hasn't started"}, and ${name} already has a schedule for it.`
    : started
      ? `${termName} has already started, and ${name} has no schedule for it.`
      : `${termName} hasn't started. ${name} has no schedule for it yet. After saving, build it in the schedule builder.`
  return (
    <div
      role="status"
      className={
        schedule.schedule && started
          ? 'space-y-2 rounded-lg bg-warning p-3 text-sm text-warning-foreground'
          : 'space-y-2 rounded-lg border p-3 text-sm text-muted-foreground'
      }
    >
      <p>{message}</p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        {schedule.schedule ? (
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge status={schedule.schedule.status} />
            <span className="font-mono">{codes.join(' · ') || 'No courses'}</span>
          </span>
        ) : (
          <span />
        )}
        <Button type="button" variant="outline" size="sm" asChild>
          <Link to={`/students/${studentId}/schedule-builder?term=${termId}`}>
            Open schedule builder
          </Link>
        </Button>
      </div>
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
function CourseChooser({
  value,
  onChange,
  choices,
  savedCourses = [],
  scheduledIds = null,
  season,
}) {
  const [removing, setRemoving] = useState(null)
  const offered = new Set(
    [...choices.retakes, ...choices.current, ...choices.addable].map((course) => course._id),
  )
  // Courses the student is taking now are taught this term, whatever their semester.
  const currentIds = new Set(choices.current.map((course) => course._id))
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
  // A course is a retake exactly when it's under "Failed courses".
  // Unchecking loses the target grade, so it asks first.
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
      description="Its target grade is cleared. Nothing is saved until you save the plan."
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
            // Not taught in the plan's term, or a required course isn't passed yet:
            // can't be added (a chosen one can still be removed).
            const notTaught =
              (currentIds.has(course._id) ? null : notTaughtReason(course, season)) ??
              (course.missingPrerequisites?.length
                ? `Needs ${course.missingPrerequisites.join(', ')} first`
                : null)
            return (
              <div
                key={course._id}
                className={
                  notTaught && !entry
                    ? 'flex flex-wrap items-center gap-3 rounded-lg border p-3 text-muted-foreground'
                    : 'flex flex-wrap items-center gap-3 rounded-lg border p-3'
                }
              >
                <Checkbox
                  id={checkboxId}
                  checked={Boolean(entry)}
                  disabled={Boolean(notTaught) && !entry}
                  onCheckedChange={(checked) => toggle(course, group.retake, checked === true)}
                />
                <Label htmlFor={checkboxId} className="min-w-0 flex-1 font-normal">
                  <span className="font-mono">{course.code}</span>
                  <span className="text-muted-foreground">
                    {course.name ? ` ${course.name}` : ''} · {course.creditHours} hours
                  </span>
                </Label>
                {notTaught ? (
                  <StatusBadge label={notTaught} tone="neutral" />
                ) : (
                  scheduledIds && (
                    <StatusBadge
                      {...(scheduledIds.has(course._id)
                        ? { label: 'In schedule', tone: 'success' }
                        : { label: 'Not in schedule', tone: 'warning' })}
                    />
                  )
                )}
                {entry && (
                  <Select
                    value={String(entry.targetGrade)}
                    onValueChange={(grade) => update(course._id, { targetGrade: Number(grade) })}
                  >
                    <SelectTrigger className="w-32" aria-label={`Target grade for ${course.code}`}>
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

// The plan's courses that aren't in the student's schedule for the plan's term: the plan
// expects them taken, so the Advisor is pointed to the schedule builder to add them.
function PlanScheduleCheck({ plan }) {
  const studentId = plan.student?._id ?? plan.student
  const termId = plan.term?._id ?? plan.term
  const [schedule, setSchedule] = useState(null)

  useEffect(() => {
    const controller = new AbortController()
    api
      .get(`/schedule-builder/students/${studentId}`, {
        params: { term: termId },
        signal: controller.signal,
      })
      // Not knowing the schedule only hides the hint; the plan itself still works.
      .then(({ data }) => !controller.signal.aborted && setSchedule(data))
      .catch(() => {})
    return () => controller.abort()
  }, [studentId, termId])

  if (!schedule) return null
  const inSchedule = new Set(
    (schedule.schedule?.entries ?? []).map((entry) => entry.course?._id ?? entry.course),
  )
  const missing = plan.courses
    .map((entry) => entry.course)
    .filter((course) => !inSchedule.has(course._id))
  if (!missing.length) return null

  const codes = missing.map((course) => course.code)
  const list =
    codes.length === 1 ? codes[0] : `${codes.slice(0, -1).join(', ')} and ${codes.at(-1)}`
  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-warning p-4 text-sm text-warning-foreground"
    >
      <p>
        <span className="font-mono">{list}</span> {codes.length === 1 ? 'is' : 'are'} in this plan
        but not in {schedule.student?.fullName ?? 'the student'}'s schedule for this term.
        {!schedule.editable &&
          ' The schedule is already processed: reopen it at step 3 to add them.'}
      </p>
      <Button variant="outline" size="sm" asChild>
        <Link to={`/students/${studentId}/schedule-builder?term=${termId}`}>
          Open schedule builder
        </Link>
      </Button>
    </div>
  )
}

function PlanDetails({
  plan,
  earlier,
  scale,
  range,
  onChanged,
  onEdit,
  createButton,
  createReasons,
}) {
  const initialMarks = () =>
    Object.fromEntries(
      plan.courses.map((entry) => [
        entry.course._id,
        entry.midtermPercentage == null ? '' : String(entry.midtermPercentage),
      ]),
    )
  const [marks, setMarks] = useState(initialMarks)
  const [saving, setSaving] = useState(false)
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
      <Button variant="outline" disabled={!plan.canCancel} onClick={() => setConfirm('cancel')}>
        Cancel plan
      </Button>
    </>
  ) : (
    createButton
  )

  return (
    <div className="space-y-6">
      <PlanSummary
        plan={plan}
        actions={summaryActions}
        reasons={open ? reasons : createReasons}
        notice={
          open &&
          `A student has one open recovery plan per semester. ${
            plan.status === RECOVERY_PLAN_STATUS.DRAFT
              ? 'Edit this one (including its semester), or cancel it to start a new one for this semester.'
              : 'Complete or cancel this one to start a new one for this semester.'
          }`
        }
      />
      {open && <PlanScheduleCheck plan={plan} />}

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

      <PlanHistory plan={plan} title={earlier.length ? 'History and earlier plans' : 'History'}>
        {earlier.length > 0 && (
          <div className="space-y-2">
            <h4 className="font-display text-sm font-semibold">Earlier plans</h4>
            <DataTable
              columns={historyColumns}
              data={earlier}
              searchable={false}
              emptyState={{ title: 'No earlier plans' }}
            />
          </div>
        )}
      </PlanHistory>

      <FormDialog
        open={confirm === 'cancel'}
        onOpenChange={(next) => !next && setConfirm(null)}
        title={`Cancel ${planTitle(plan)}?`}
        description="The plan stops and can't be reopened. The reason is kept in its history."
        schema={cancelSchema}
        defaultValues={{ reason: '' }}
        submitLabel="Cancel plan"
        successMessage="Recovery plan cancelled"
        onSubmit={async (values) => {
          await api.post(`/students/recovery-plans/${plan._id}/cancel`, {
            cancelReason: values.reason.trim(),
          })
          onChanged()
        }}
      >
        {(form) => (
          <FormField form={form} name="reason" label="Reason">
            {(field) => <Textarea rows={3} maxLength={CANCEL_REASON_MAX} {...field} />}
          </FormField>
        )}
      </FormDialog>
      <ConfirmDialog
        open={confirm === 'complete'}
        onOpenChange={(next) => !next && setConfirm(null)}
        title={`Complete ${planTitle(plan)}?`}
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
