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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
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
  courseIds: z.array(z.string()).min(1, 'Select at least one course'),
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
  const [selectedRequest, setSelectedRequest] = useState(null)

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
        id: 'advisor',
        accessorFn: (row) => row.requestedBy?.fullName ?? '',
        header: 'Requesting advisor',
      },
      {
        id: 'settlementOption',
        accessorFn: (row) => row.settlementOption ?? 'not selected',
        header: 'Settlement option',
      },
      {
        id: 'settlementStatus',
        accessorFn: (row) => row.settlementStatus ?? 'not started',
        header: 'Settlement status',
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
      items: values.courseIds.map((courseId) => ({ courseId })),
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
        onRowClick={(request) => setSelectedRequest(request)}
        filters={[
          {
            column: 'decision',
            label: 'Status',
            options: Object.entries(labels).map(([value, label]) => ({ value, label })),
          },
          {
            column: 'advisor',
            label: 'Requesting advisor',
            options: [
              ...new Map(
                requests
                  .map((r) => [r.requestedBy?._id, r.requestedBy?.fullName])
                  .filter(([id, name]) => id && name),
              ).entries(),
            ].map(([, label]) => ({ value: label, label })),
          },
          {
            column: 'settlementOption',
            label: 'Settlement option',
            options: [...new Set(requests.map((r) => r.settlementOption ?? 'not selected'))].map(
              (value) => ({ value, label: value }),
            ),
          },
          {
            column: 'settlementStatus',
            label: 'Settlement status',
            options: [...new Set(requests.map((r) => r.settlementStatus ?? 'not started'))].map(
              (value) => ({ value, label: value }),
            ),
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
          defaultValues={{ studentId: '', courseIds: [] }}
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
              <FormField form={form} name="courseIds" label="Courses">
                {(field) => (
                  <div className="max-h-56 space-y-2 overflow-y-auto rounded-md border p-3">
                    {options.courses.map((course) => (
                      <label key={course._id} className="flex items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={field.value.includes(course._id)}
                          onChange={(event) =>
                            field.onChange(
                              event.target.checked
                                ? [...field.value, course._id]
                                : field.value.filter((id) => id !== course._id),
                            )
                          }
                        />
                        {course.code} — {course.name} ({course.creditHours}h)
                      </label>
                    ))}
                  </div>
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
      <Dialog
        open={Boolean(selectedRequest)}
        onOpenChange={(open) => !open && setSelectedRequest(null)}
      >
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Request {selectedRequest?.reference}</DialogTitle>
            <DialogDescription>
              Submitted{' '}
              {selectedRequest?.createdAt
                ? new Date(selectedRequest.createdAt).toLocaleString()
                : '—'}
            </DialogDescription>
          </DialogHeader>
          {selectedRequest && (
            <div className="grid gap-5 text-sm sm:grid-cols-2">
              <Detail
                label="Student"
                value={`${selectedRequest.student?.fullName ?? '—'} (${selectedRequest.student?.studentId ?? '—'})`}
              />
              <Detail
                label="Requesting Advisor"
                value={selectedRequest.requestedBy?.fullName ?? '—'}
              />
              <Detail
                label="Decision"
                value={labels[selectedRequest.decision] ?? selectedRequest.decision}
              />
              <Detail
                label="Settlement status"
                value={selectedRequest.settlementStatus ?? 'Not started'}
              />
              <Detail
                label="Settlement option"
                value={selectedRequest.settlementOption ?? 'Not selected'}
              />
              <Detail
                label="Eligibility"
                value={`Allowance ${selectedRequest.eligibility?.standardAllowance ?? '—'}h; before ${selectedRequest.eligibility?.hoursBefore ?? '—'}h; after ${selectedRequest.eligibility?.hoursAfter ?? '—'}h; graduating within a year: ${selectedRequest.eligibility?.graduatingWithinYear ? 'yes' : 'no'}; probation: ${selectedRequest.eligibility?.probation ? 'yes' : 'no'}`}
              />
              <div className="sm:col-span-2">
                <h3 className="mb-2 font-medium">Courses and itemized cost</h3>
                <div className="divide-y rounded-md border">
                  {selectedRequest.items?.map((item) => (
                    <div key={item.course?._id} className="flex justify-between gap-4 p-3">
                      <span>
                        {item.course?.code} — {item.course?.name} · {item.creditHours}h ·{' '}
                        {item.isRepeat ? 'Repeat' : 'New'}
                      </span>
                      <span>{item.subtotal} EGP</span>
                    </div>
                  ))}
                </div>
                <div className="mt-2 flex justify-between font-semibold">
                  <span>Total · {selectedRequest.totalHours} hours</span>
                  <span>{selectedRequest.totalAmount} EGP</span>
                </div>
              </div>
              <Detail label="Decision note" value={selectedRequest.responseNote ?? '—'} />
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

function Detail({ label, value }) {
  return (
    <div>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="mt-1 font-medium">{value}</div>
    </div>
  )
}
