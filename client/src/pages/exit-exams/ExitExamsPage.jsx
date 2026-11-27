import { useCallback, useEffect, useState } from 'react'
import { z } from 'zod'
import { toast } from 'sonner'
import { useAuth } from '@/context/auth-context'
import { ROLES, REQUEST_DECISION as EXIT_EXAM_STATUS, GRADUATION_PLAN_STATUS } from '@/constants'
import api, { getErrorMessage } from '@/lib/api'
import PageHeader from '@/components/PageHeader'
import DataTable from '@/components/DataTable'
import FormDialog from '@/components/form/FormDialog'
import FormField from '@/components/form/FormField'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { Choice, DecisionDialog, PlanningStatus } from '@/pages/graduation-plans/planning-ui'

const schema = z.object({
  student: z.string().min(1, 'Choose a student'),
  course: z.string().min(1, 'Choose the remaining failed course'),
  reason: z.string().trim().min(1, 'Explain why the course cannot be repeated').max(1000),
  plan: z.string(),
})
export default function ExitExamsPage() {
  const { user } = useAuth()
  const advisor = user.role === ROLES.ADVISOR,
    coordinator = user.role === ROLES.COORDINATOR
  const [requests, setRequests] = useState([])
  const [students, setStudents] = useState([])
  const [drafts, setDrafts] = useState([])
  const [context, setContext] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [open, setOpen] = useState(false)
  const [review, setReview] = useState(null)
  const load = useCallback(async () => {
    if (!user._id) return
    setLoading(true)
    setError('')
    try {
      setRequests((await api.get('/exit-exams')).data)
      if (advisor) {
        const [options, plans] = await Promise.all([
          api.get('/graduation-plans/options'),
          api.get('/graduation-plans'),
        ])
        setStudents(options.data.students)
        setDrafts(plans.data.filter((p) => p.status === GRADUATION_PLAN_STATUS.DRAFT))
      }
    } catch (e) {
      setError(getErrorMessage(e))
    } finally {
      setLoading(false)
    }
  }, [advisor, user._id])
  useEffect(() => {
    let active = true
    Promise.resolve().then(() => {
      if (active) load()
    })
    return () => {
      active = false
    }
  }, [load])
  const columns = [
    {
      id: 'student',
      accessorFn: (r) => `${r.student?.studentId} · ${r.student?.fullName}`,
      header: 'Student',
    },
    { id: 'course', accessorFn: (r) => `${r.course?.code} · ${r.course?.name}`, header: 'Course' },
    { id: 'advisor', accessorFn: (r) => r.advisor?.fullName, header: 'Advisor' },
    {
      accessorKey: 'status',
      header: 'Status',
      cell: ({ getValue }) => <PlanningStatus status={getValue()} />,
    },
    {
      accessorKey: 'reason',
      header: 'Why a repeat is not possible',
      cell: ({ getValue }) => <p className="max-w-64 whitespace-pre-wrap">{getValue()}</p>,
    },
    {
      accessorKey: 'responseNote',
      header: 'Coordinator response',
      cell: ({ getValue }) => (
        <p className="max-w-64 whitespace-pre-wrap">{getValue() || 'Awaiting decision'}</p>
      ),
    },
    {
      accessorKey: 'decidedAt',
      header: 'Decision date',
      cell: ({ getValue }) =>
        getValue()
          ? new Date(getValue()).toLocaleDateString('en-GB', { dateStyle: 'medium' })
          : '—',
    },
    ...(coordinator
      ? [
          {
            id: 'review',
            header: 'Review',
            enableSorting: false,
            cell: ({ row }) =>
              row.original.status === EXIT_EXAM_STATUS.PENDING ? (
                <Button variant="outline" onClick={() => setReview(row.original)}>
                  Approve or reject
                </Button>
              ) : (
                <span className="text-muted-foreground">Decision recorded</span>
              ),
          },
        ]
      : []),
  ]
  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title="Exit-exam requests"
        meta="An approved exit exam can replace exactly one remaining failed course that cannot be repeated before graduation."
        actions={
          advisor && (
            <Button
              onClick={() => {
                setContext(null)
                setOpen(true)
              }}
            >
              Request exit exam
            </Button>
          )
        }
      />
      {error && (
        <div
          role="alert"
          className="flex items-center justify-between rounded-lg bg-danger p-4 text-danger-foreground"
        >
          <p>{error}</p>
          <Button variant="outline" onClick={load}>
            Retry
          </Button>
        </div>
      )}
      {!error && (
        <DataTable
          columns={columns}
          data={requests}
          loading={loading}
          searchPlaceholder="Search exit-exam requests"
          filters={[
            {
              column: 'status',
              label: 'Status',
              options: Object.values(EXIT_EXAM_STATUS).map((value) => ({ value, label: value })),
            },
          ]}
          emptyState={{
            title: 'No exit-exam requests',
            description: advisor
              ? 'Request an exit exam when the student meets the eligibility rules.'
              : 'Requests and Coordinator responses appear here when available.',
          }}
        />
      )}
      <FormDialog
        open={open}
        onOpenChange={setOpen}
        title="Request an exit exam"
        description="The student must have exactly one remaining failed course. Explain why it cannot be placed in any of the next three planning terms."
        schema={schema}
        defaultValues={{ student: '', course: '', reason: '', plan: '' }}
        submitLabel="Submit request"
        successMessage="Exit-exam request submitted"
        onSubmit={async (values) => {
          await api.post('/exit-exams', values)
          await load()
        }}
      >
        {(form) => (
          <>
            <FormField form={form} name="student" label="Advising student">
              {(field) => (
                <Choice
                  value={field.value}
                  onChange={async (value) => {
                    field.onChange(value)
                    form.setValue('course', '')
                    form.setValue('plan', '')
                    setContext(null)
                    if (value) {
                      try {
                        setContext((await api.get(`/graduation-plans/context/${value}`)).data)
                      } catch (e) {
                        toast.error(getErrorMessage(e))
                      }
                    }
                  }}
                  label="Student"
                  options={students.map((s) => ({
                    value: s._id,
                    label: `${s.studentId} · ${s.fullName}`,
                  }))}
                />
              )}
            </FormField>
            {context && context.failedIds.length !== 1 && (
              <p role="alert" className="text-sm text-danger-foreground">
                This student has {context.failedIds.length} remaining failed courses. Exactly one is
                required.
              </p>
            )}
            <FormField form={form} name="course" label="Remaining failed course">
              {(field) => (
                <Choice
                  value={field.value}
                  onChange={field.onChange}
                  label="Failed course"
                  options={(context?.remaining ?? [])
                    .filter(
                      (c) => context.failedIds.length === 1 && context.failedIds.includes(c._id),
                    )
                    .map((c) => ({ value: c._id, label: `${c.code} · ${c.name}` }))}
                />
              )}
            </FormField>
            <FormField form={form} name="plan" label="Saved draft for placement checks (optional)">
              {(field) => (
                <Choice
                  value={field.value}
                  onChange={field.onChange}
                  label="Saved draft"
                  options={drafts
                    .filter((p) => p.student?._id === form.getValues('student'))
                    .map((p) => ({ value: p._id, label: p.title }))}
                />
              )}
            </FormField>
            <FormField
              form={form}
              name="reason"
              label="Why the course cannot be repeated before graduation"
            >
              {(field) => <Textarea {...field} rows={4} />}
            </FormField>
          </>
        )}
      </FormDialog>
      <DecisionDialog
        open={Boolean(review)}
        onOpenChange={(value) => !value && setReview(null)}
        title={`Review exit exam · ${review?.course?.code ?? ''}`}
        choices={[
          { value: EXIT_EXAM_STATUS.APPROVED, label: 'Approve' },
          { value: EXIT_EXAM_STATUS.REJECTED, label: 'Reject' },
        ]}
        onSubmit={async (values) => {
          await api.post(`/exit-exams/${review._id}/decision`, values)
          await load()
        }}
      />
    </div>
  )
}
