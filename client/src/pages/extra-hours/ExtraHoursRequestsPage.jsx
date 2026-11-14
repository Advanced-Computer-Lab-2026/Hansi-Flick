import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { z } from 'zod'
import ConfirmDialog from '@/components/ConfirmDialog'
import DataTable from '@/components/DataTable'
import FormDialog from '@/components/form/FormDialog'
import FormField from '@/components/form/FormField'
import PageHeader from '@/components/PageHeader'
import StatusBadge from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { EXTRA_HOURS_DECISION, ROLES } from '@/constants'
import { useAuth } from '@/context/auth-context'
import api, { getErrorMessage } from '@/lib/api'

const requestSchema = z.object({
  studentId: z.string().min(1, 'Select a student'),
  courseId: z.string().min(1, 'Select a course'),
  creditHours: z.coerce.number().int().min(1, 'Enter at least one hour'),
  isRepeat: z.boolean(),
})

const labels = {
  [EXTRA_HOURS_DECISION.PENDING]: 'Pending coordinator decision',
  [EXTRA_HOURS_DECISION.APPROVED]: 'Approved',
  [EXTRA_HOURS_DECISION.REJECTED]: 'Rejected',
  [EXTRA_HOURS_DECISION.WITHDRAWN]: 'Withdrawn',
}

export default function ExtraHoursRequestsPage() {
  const { user } = useAuth()
  const advisor = user?.role === ROLES.ADVISOR
  const [requests, setRequests] = useState([])
  const [options, setOptions] = useState({ students: [], courses: [] })
  const [loading, setLoading] = useState(true)
  const [createOpen, setCreateOpen] = useState(false)
  const [action, setAction] = useState(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const response = await api.get('/extra-hours-requests')
      setRequests(response.data ?? [])
      if (advisor) {
        const optionResponse = await api.get('/extra-hours-requests/options')
        setOptions(optionResponse.data ?? { students: [], courses: [] })
      }
    } catch (error) {
      toast.error(getErrorMessage(error, 'Could not load extra-hours requests'))
    } finally {
      setLoading(false)
    }
  }, [advisor])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load()
  }, [load])

  const columns = useMemo(
    () => [
      {
        accessorKey: 'reference',
        header: 'Reference',
        cell: ({ getValue }) => <span className="font-mono text-xs">{getValue()}</span>,
      },
      {
        id: 'student',
        accessorFn: (row) => row.student?.fullName ?? '',
        header: 'Student',
        cell: ({ row }) => (
          <div>
            <div className="font-medium">{row.original.student?.fullName}</div>
            <div className="text-xs text-muted-foreground">{row.original.student?.studentId}</div>
          </div>
        ),
      },
      { accessorKey: 'totalHours', header: 'Hours' },
      {
        accessorKey: 'totalAmount',
        header: 'Estimated cost',
        cell: ({ getValue }) => `${getValue() ?? 0} EGP`,
      },
      {
        accessorKey: 'decision',
        header: 'Status',
        cell: ({ getValue }) => (
          <StatusBadge
            status={getValue()}
            label={labels[getValue()] ?? getValue()}
            tone={
              getValue() === 'approved'
                ? 'success'
                : getValue() === 'rejected' || getValue() === 'withdrawn'
                  ? 'neutral'
                  : 'warning'
            }
          />
        ),
      },
      {
        id: 'actions',
        header: 'Actions',
        enableSorting: false,
        cell: ({ row }) =>
          row.original.decision === EXTRA_HOURS_DECISION.PENDING &&
          (advisor ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setAction({ type: 'withdraw', request: row.original })}
            >
              Withdraw
            </Button>
          ) : (
            <div className="flex gap-2">
              <Button
                size="sm"
                onClick={() => setAction({ type: 'approve', request: row.original })}
              >
                Approve
              </Button>
              <Button
                size="sm"
                variant="destructive"
                onClick={() => setAction({ type: 'reject', request: row.original })}
              >
                Reject
              </Button>
            </div>
          )),
      },
    ],
    [advisor],
  )

  const submit = async (values) => {
    await api.post('/extra-hours-requests', {
      studentId: values.studentId,
      items: [
        { courseId: values.courseId, creditHours: values.creditHours, isRepeat: values.isRepeat },
      ],
    })
    await load()
  }

  const confirmAction = async () => {
    if (action.type === 'withdraw')
      await api.patch(`/extra-hours-requests/${action.request._id}/withdraw`, {})
    else
      await api.patch(`/extra-hours-requests/${action.request._id}/decision`, {
        decision: action.type === 'approve' ? 'approved' : 'rejected',
      })
    await load()
  }

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title="Extra-hours requests"
        meta={
          <span>
            {advisor
              ? 'Submit requests for assigned advising students'
              : 'Review requests awaiting your decision'}
          </span>
        }
        actions={advisor && <Button onClick={() => setCreateOpen(true)}>New request</Button>}
      />
      <DataTable
        columns={columns}
        data={requests}
        loading={loading}
        searchPlaceholder="Search by reference or student"
        filters={[
          {
            column: 'decision',
            label: 'Status',
            options: Object.entries(labels).map(([value, label]) => ({ value, label })),
          },
        ]}
        emptyState={{
          title: 'No extra-hours requests',
          description: advisor
            ? 'Submit a request for one of your assigned students.'
            : 'New advisor requests will appear here.',
        }}
      />
      {advisor && (
        <FormDialog
          open={createOpen}
          onOpenChange={setCreateOpen}
          title="Submit extra-hours request"
          description="The request is sent to the coordinator for review."
          schema={requestSchema}
          defaultValues={{ studentId: '', courseId: '', creditHours: 1, isRepeat: false }}
          submitLabel="Submit request"
          successMessage="Extra-hours request submitted"
          onSubmit={submit}
        >
          {(form) => (
            <>
              <FormField form={form} name="studentId" label="Advising student">
                {(field) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select a student" />
                    </SelectTrigger>
                    <SelectContent>
                      {options.students.map((student) => (
                        <SelectItem key={student._id} value={student._id}>
                          {student.fullName} ({student.studentId})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </FormField>
              <FormField form={form} name="courseId" label="Course">
                {(field) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger>
                      <SelectValue placeholder="Select a course" />
                    </SelectTrigger>
                    <SelectContent>
                      {options.courses.map((course) => (
                        <SelectItem key={course._id} value={course._id}>
                          {course.code} — {course.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </FormField>
              <FormField form={form} name="creditHours" label="Credit hours">
                {(field) => <Input type="number" min="1" {...field} />}
              </FormField>
              <FormField form={form} name="isRepeat" label="Course type">
                {(field) => (
                  <Select
                    value={field.value ? 'repeat' : 'new'}
                    onValueChange={(value) => field.onChange(value === 'repeat')}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="new">New course</SelectItem>
                      <SelectItem value="repeat">Repeated course</SelectItem>
                    </SelectContent>
                  </Select>
                )}
              </FormField>
            </>
          )}
        </FormDialog>
      )}
      <ConfirmDialog
        open={Boolean(action)}
        onOpenChange={(open) => !open && setAction(null)}
        title={
          action?.type === 'withdraw'
            ? 'Withdraw request?'
            : `${action?.type === 'approve' ? 'Approve' : 'Reject'} request?`
        }
        description={action?.request?.reference}
        confirmLabel={
          action?.type === 'approve' ? 'Approve' : action?.type === 'reject' ? 'Reject' : 'Withdraw'
        }
        destructive={action?.type !== 'approve'}
        successMessage="Request updated"
        onConfirm={confirmAction}
      />
    </div>
  )
}
