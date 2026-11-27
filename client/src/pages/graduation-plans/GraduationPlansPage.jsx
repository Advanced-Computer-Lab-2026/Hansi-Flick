import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { z } from 'zod'
import { toast } from 'sonner'
import { useAuth } from '@/context/auth-context'
import {
  GRADUATION_PLAN_STATUS as STATUS,
  REQUEST_DECISION,
  ROLES,
  SEASON_LABELS,
  MAX_TOTAL_CREDIT_HOURS,
} from '@/constants'
import api, { getErrorMessage } from '@/lib/api'
import PageHeader from '@/components/PageHeader'
import DataTable from '@/components/DataTable'
import EmptyState from '@/components/EmptyState'
import ConfirmDialog from '@/components/ConfirmDialog'
import FormDialog from '@/components/form/FormDialog'
import FormSheet from '@/components/form/FormSheet'
import FormField from '@/components/form/FormField'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Skeleton } from '@/components/ui/skeleton'
import { Choice, DecisionDialog, PlanningStatus } from './planning-ui'

const termLabel = (term) => `${SEASON_LABELS[term.season]} ${term.academicYear}`
const studentSchema = z.object({ student: z.string().min(1, 'Choose a student') })
const editorSchema = z.object({
  title: z.string().trim().min(1).max(160),
  notes: z.string().max(4000),
  placements: z.record(z.string(), z.string()),
  exitExamRequest: z.string(),
})
const formatDate = (value) =>
  value ? new Date(value).toLocaleDateString('en-GB', { dateStyle: 'medium' }) : 'Not submitted'
const showError = (error) =>
  toast.error(
    [getErrorMessage(error), ...(error?.response?.data?.errors ?? []).map((e) => e.message)].join(
      ' · ',
    ),
  )

export default function GraduationPlansPage() {
  const { user } = useAuth()
  const { id } = useParams()
  const navigate = useNavigate()
  const advisor = user.role === ROLES.ADVISOR,
    coordinator = user.role === ROLES.COORDINATOR
  const staff = advisor || coordinator
  const root = staff ? '/graduation-plans' : '/graduation-plan'
  const [plans, setPlans] = useState([])
  const [plan, setPlan] = useState(null)
  const [options, setOptions] = useState({ students: [], advisors: [] })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [filters, setFilters] = useState({ status: '', advisor: '', from: '', to: '', q: '' })
  const [applied, setApplied] = useState({})
  const [chooseStudent, setChooseStudent] = useState(false)
  const [editor, setEditor] = useState(null)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [submitOpen, setSubmitOpen] = useState(false)
  const [decisionOpen, setDecisionOpen] = useState(false)
  const load = useCallback(async () => {
    if (!user._id) return
    setLoading(true)
    setError('')
    try {
      const response = await api.get(id ? `/graduation-plans/${id}` : '/graduation-plans', {
        params: applied,
      })
      if (id) setPlan(response.data)
      else setPlans(response.data)
      if (staff) setOptions((await api.get('/graduation-plans/options')).data)
    } catch (e) {
      setError(getErrorMessage(e))
    } finally {
      setLoading(false)
    }
  }, [id, applied, staff, user._id])
  useEffect(() => {
    let active = true
    Promise.resolve().then(() => {
      if (active) load()
    })
    return () => {
      active = false
    }
  }, [load])
  const openEditor = async (studentId, existing = null) => {
    try {
      const { data: context } = await api.get(`/graduation-plans/context/${studentId}`)
      setEditor({ context, existing })
    } catch (e) {
      showError(e)
    }
  }
  const save = async (values) => {
    const payload = {
      student: editor.context.student._id,
      title: values.title,
      notes: values.notes,
      exitExamRequest: values.exitExamRequest || null,
      assignments: Object.entries(values.placements)
        .filter(([, term]) => term)
        .map(([course, term]) => ({ course, term })),
    }
    if (editor.existing) await api.patch(`/graduation-plans/${editor.existing._id}`, payload)
    else await api.post('/graduation-plans', payload)
    await load()
  }
  const columns = [
    {
      id: 'student',
      accessorFn: (p) => `${p.student?.studentId} ${p.student?.fullName}`,
      header: 'Student',
    },
    { accessorKey: 'title', header: 'Plan' },
    {
      id: 'advisor',
      accessorFn: (p) => `${p.advisor?.fullName} ${p.advisor?.email}`,
      header: 'Advisor',
    },
    {
      accessorKey: 'status',
      header: 'Status',
      cell: ({ getValue }) => <PlanningStatus status={getValue()} />,
    },
    {
      accessorKey: 'submittedAt',
      header: 'Submission date',
      cell: ({ getValue }) => formatDate(getValue()),
    },
    {
      id: 'view',
      header: '',
      enableSorting: false,
      cell: ({ row }) => (
        <Button variant="outline" onClick={() => navigate(`${root}/${row.original._id}`)}>
          View plan
        </Button>
      ),
    },
  ]
  const editable = advisor && plan?.status === STATUS.DRAFT
  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title={
          id
            ? (plan?.title ?? 'Graduation plan')
            : staff
              ? 'Graduation plans'
              : 'My accepted graduation plans'
        }
        breadcrumbs={id ? [{ label: 'Graduation plans', to: root }] : []}
        meta={
          id
            ? staff
              ? 'Only the creating Advisor can edit a private draft. Submitted plans are read-only.'
              : 'Accepted by the Coordinator. This plan is read-only.'
            : 'Plan the remaining graduation courses within one year.'
        }
        actions={
          <>
            {advisor && !id && (
              <Button onClick={() => setChooseStudent(true)}>Create private draft</Button>
            )}
            {id && (
              <Button variant="outline" onClick={() => navigate(root)}>
                Back to plans
              </Button>
            )}
          </>
        }
      />
      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-4 rounded-lg bg-danger p-4 text-danger-foreground"
        >
          <p>{error}</p>
          <Button variant="outline" onClick={load}>
            Retry
          </Button>
        </div>
      )}
      {coordinator && !id && (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            setApplied({ ...filters })
          }}
          className="grid gap-4 rounded-xl border bg-card p-5 sm:grid-cols-3"
        >
          <label className="flex flex-col gap-2 text-sm">
            Student ID or Advisor name/email
            <Input
              value={filters.q}
              onChange={(e) => setFilters({ ...filters, q: e.target.value })}
            />
          </label>
          <label className="flex flex-col gap-2 text-sm">
            Status
            <Choice
              value={filters.status}
              onChange={(status) => setFilters({ ...filters, status })}
              label="Status"
              options={[
                { value: STATUS.SUBMITTED, label: 'Submitted' },
                { value: STATUS.ACCEPTED, label: 'Accepted' },
              ]}
            />
          </label>
          <label className="flex flex-col gap-2 text-sm">
            Advisor
            <Choice
              value={filters.advisor}
              onChange={(value) => setFilters({ ...filters, advisor: value })}
              label="Advisor"
              options={options.advisors.map((a) => ({ value: a._id, label: a.fullName }))}
            />
          </label>
          <label className="flex flex-col gap-2 text-sm">
            Submitted from
            <Input
              type="date"
              value={filters.from}
              onChange={(e) => setFilters({ ...filters, from: e.target.value })}
            />
          </label>
          <label className="flex flex-col gap-2 text-sm">
            Submitted through
            <Input
              type="date"
              value={filters.to}
              onChange={(e) => setFilters({ ...filters, to: e.target.value })}
            />
          </label>
          <div className="flex items-end gap-2">
            <Button type="submit">Apply filters</Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setFilters({ status: '', advisor: '', from: '', to: '', q: '' })
                setApplied({})
              }}
            >
              Clear
            </Button>
          </div>
          <p className="text-sm text-muted-foreground sm:col-span-3">
            Rejected plans return to private drafts and leave this list until resubmitted.
          </p>
        </form>
      )}
      {!id && !error && (
        <DataTable
          columns={columns}
          data={plans}
          loading={loading}
          searchPlaceholder="Search plans"
          filters={
            advisor
              ? [
                  {
                    column: 'status',
                    label: 'Status',
                    options: Object.values(STATUS).map((value) => ({ value, label: value })),
                  },
                ]
              : []
          }
          emptyState={{
            title: staff ? 'No graduation plans' : 'No accepted plan yet',
            description: staff
              ? 'Submitted plans and your private drafts appear here when available.'
              : 'Your plan appears here only after Coordinator acceptance.',
          }}
        />
      )}
      {id && loading && <Skeleton className="h-64 w-full" />}
      {id && !loading && !error && plan && (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <PlanningStatus status={plan.status} />
            <span className="font-mono">{plan.student?.studentId}</span>
            <span>{plan.student?.fullName}</span>
            <span className="text-muted-foreground">Advisor: {plan.advisor?.fullName}</span>
          </div>
          <div className="flex flex-wrap gap-3">
            {editable ? (
              <>
                <Button onClick={() => openEditor(plan.student._id, plan)}>Edit draft</Button>
                <Button variant="outline" onClick={() => setSubmitOpen(true)}>
                  Submit for review
                </Button>
                <Button variant="destructive" onClick={() => setDeleteOpen(true)}>
                  Delete draft
                </Button>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">
                {plan.status === STATUS.SUBMITTED
                  ? 'This plan is awaiting the Coordinator’s decision and cannot be edited or deleted.'
                  : 'Accepted plans are read-only.'}
              </p>
            )}
            {coordinator && plan.status === STATUS.SUBMITTED && (
              <Button onClick={() => setDecisionOpen(true)}>Accept or reject</Button>
            )}
          </div>
          {/* The Advisor's working notes are for staff, not the student (req 114). */}
          {staff && plan.notes && (
            <div className="rounded-xl border bg-card p-5">
              <p className="text-xs text-muted-foreground">Advisor notes</p>
              <p className="mt-1 whitespace-pre-wrap">{plan.notes}</p>
            </div>
          )}
          {plan.terms.map((term) => {
            const rows = plan.assignments.filter((a) => a.term?._id === term._id)
            return (
              <section key={term._id} className="flex flex-col gap-4">
                <h2 className="font-display text-2xl">{termLabel(term)}</h2>
                <p className="text-sm text-muted-foreground">
                  {rows.reduce((sum, a) => sum + (a.course?.creditHours ?? 0), 0)} credit hours
                </p>
                <DataTable
                  data={rows}
                  columns={[
                    { id: 'code', accessorFn: (a) => a.course?.code, header: 'Code' },
                    { id: 'name', accessorFn: (a) => a.course?.name, header: 'Course' },
                    { id: 'credits', accessorFn: (a) => a.course?.creditHours, header: 'Credits' },
                  ]}
                  emptyState={{ title: 'No courses assigned to this term' }}
                />
              </section>
            )
          })}
          {plan.exitExamRequest && (
            <section className="rounded-xl border bg-card p-5">
              <h2 className="font-display text-xl">Approved exit exam</h2>
              <p>
                {plan.exitExamRequest.course?.code} · {plan.exitExamRequest.course?.name}
              </p>
            </section>
          )}
          {plan.decisions.length > 0 && (
            <section className="flex flex-col gap-4">
              <h2 className="font-display text-2xl">Coordinator responses</h2>
              {plan.decisions.map((d, i) => (
                <div key={i} className="rounded-xl border bg-card p-5">
                  <p>
                    {d.decision === REQUEST_DECISION.REJECTED
                      ? 'Returned to private draft'
                      : 'Accepted'}{' '}
                    · {formatDate(d.decidedAt)}
                  </p>
                  <p className="mt-2 whitespace-pre-wrap text-muted-foreground">{d.note}</p>
                </div>
              ))}
            </section>
          )}
        </>
      )}
      <FormDialog
        open={chooseStudent}
        onOpenChange={setChooseStudent}
        title="Choose an advising student"
        schema={studentSchema}
        defaultValues={{ student: '' }}
        submitLabel="Continue"
        onSubmit={async (values) => {
          await openEditor(values.student)
        }}
      >
        {(form) => (
          <FormField form={form} name="student" label="Student">
            {(field) => (
              <Choice
                value={field.value}
                onChange={field.onChange}
                label="Student"
                options={options.students.map((s) => ({
                  value: s._id,
                  label: `${s.studentId} · ${s.fullName}`,
                }))}
              />
            )}
          </FormField>
        )}
      </FormDialog>
      {editor && (
        <FormSheet
          open
          onOpenChange={(open) => !open && setEditor(null)}
          title={editor.existing ? 'Edit private draft' : 'Create private draft'}
          description="Unfinished drafts stay private. Every course must be assigned before submission, except one covered by an approved exit exam."
          schema={editorSchema}
          defaultValues={{
            title: editor.existing?.title ?? 'Graduation plan',
            notes: editor.existing?.notes ?? '',
            placements: Object.fromEntries(
              editor.context.remaining.map((c) => [
                c._id,
                editor.existing?.assignments.find((a) => a.course?._id === c._id)?.term?._id ?? '',
              ]),
            ),
            exitExamRequest: editor.existing?.exitExamRequest?._id ?? '',
          }}
          onSubmit={save}
          submitLabel="Save private draft"
          successMessage="Private draft saved"
        >
          {(form) => <PlanFields form={form} context={editor.context} />}
        </FormSheet>
      )}
      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="Delete private draft?"
        description="This removes the draft and its saved assignments. It cannot be restored."
        confirmLabel="Delete draft"
        destructive
        successMessage="Draft deleted"
        onConfirm={async () => {
          await api.delete(`/graduation-plans/${id}`)
          navigate(root)
        }}
      />
      <ConfirmDialog
        open={submitOpen}
        onOpenChange={setSubmitOpen}
        title="Submit graduation plan?"
        description="The server checks all remaining courses, prerequisites, published offerings and credit limits. The plan becomes read-only and visible to the Coordinator."
        confirmLabel="Submit plan"
        successMessage="Plan submitted"
        onConfirm={async () => {
          try {
            await api.post(`/graduation-plans/${id}/submit`)
            await load()
          } catch (e) {
            // ConfirmDialog shows the toast; add the server's details to that one message.
            const body = e?.response?.data
            if (body?.errors?.length)
              body.message = [body.message, ...body.errors.map((item) => item.message)].join(' · ')
            throw e
          }
        }}
      />
      <DecisionDialog
        open={decisionOpen}
        onOpenChange={setDecisionOpen}
        title="Review graduation plan"
        choices={[
          { value: STATUS.ACCEPTED, label: 'Accept: completion within one year' },
          { value: REQUEST_DECISION.REJECTED, label: 'Reject: return to private draft' },
        ]}
        onSubmit={async (values) => {
          await api.post(`/graduation-plans/${id}/decision`, values)
          navigate(root)
        }}
      />
    </div>
  )
}

function PlanFields({ form, context }) {
  const placements = form.watch('placements')
  return (
    <>
      <FormField form={form} name="title" label="Title">
        {(field) => <Input {...field} />}
      </FormField>
      <FormField form={form} name="notes" label="Advisor notes">
        {(field) => <Textarea {...field} rows={3} />}
      </FormField>
      <div className="grid gap-3">
        {context.terms.map((t) => {
          const hours =
            context.remaining
              .filter((c) => placements[c._id] === t._id)
              .reduce((sum, c) => sum + c.creditHours, 0) +
            (context.currentByTerm?.[t._id] ?? []).reduce((sum, c) => sum + c.creditHours, 0)
          const selected = [
            ...context.remaining.filter((c) => placements[c._id] === t._id),
            ...(context.currentByTerm?.[t._id] ?? []).map((c) => ({ ...c, _id: c.id })),
          ]
          const extra = selected.reduce(
            (sum, c) => sum + Math.min(context.extraHours?.[t._id]?.[c._id] ?? 0, c.creditHours),
            0,
          )
          const limit = Math.min(MAX_TOTAL_CREDIT_HOURS, context.standardLimit + extra)
          return (
            <p
              key={t._id}
              className={
                hours > limit ? 'text-sm text-danger-foreground' : 'text-sm text-muted-foreground'
              }
            >
              {termLabel(t)}: {hours} / {limit} credit hours
            </p>
          )
        })}
      </div>
      {context.terms
        .filter((t) => context.currentByTerm?.[t._id]?.length)
        .map((t) => (
          <p key={t._id} className="text-sm text-muted-foreground">
            Already current in {termLabel(t)}:{' '}
            {context.currentByTerm[t._id].map((c) => c.code).join(', ')}. These hours are included
            in the term load.
          </p>
        ))}
      {!context.remaining.length && <EmptyState title="No remaining courses" />}
      {context.electiveSlots?.length > 0 && (
        <p className="text-sm text-muted-foreground">
          Choose exactly {context.electiveSlots.length} remaining electives from the options below.
          Leave other elective options unassigned. At most two electives may be placed in one term.
        </p>
      )}
      {context.remaining.map((course) => (
        <FormField
          key={course._id}
          form={form}
          name={`placements.${course._id}`}
          label={`${course.code} · ${course.name} (${course.creditHours} credits)${context.fixedRemaining?.includes(course._id) ? '' : ' · elective option'}`}
        >
          {(field) => (
            <Choice
              value={field.value}
              onChange={field.onChange}
              label={`Term for ${course.code}`}
              options={context.terms.map((t) => ({
                value: t._id,
                label: `${termLabel(t)}${!course.offeringSeasons.includes(t.season) || !context.offerings.some((o) => o.course === course._id && o.term === t._id) ? ' · no published offering' : ''}`,
              }))}
            />
          )}
        </FormField>
      ))}
      <FormField form={form} name="exitExamRequest" label="Approved exit exam (optional)">
        {(field) => (
          <Choice
            value={field.value}
            onChange={field.onChange}
            label="Approved exit exam"
            options={context.approvedExams.map((e) => ({
              value: e._id,
              label: e.course?.code ?? e._id,
            }))}
          />
        )}
      </FormField>
      <p className="text-sm text-muted-foreground">
        Save unfinished work as a draft. Submission validates prerequisite order, published
        offerings and term limits. An exit exam replaces only the approved unassigned failed course.
      </p>
    </>
  )
}
