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
import { Textarea } from '@/components/ui/textarea'
import {
  EXTRA_HOURS_DECISION,
  ROLES,
  SETTLEMENT_OPTION_LABELS,
  SETTLEMENT_STATUS_LABELS,
} from '@/constants'
import { useAuth } from '@/context/auth-context'
import api, { getErrorMessage } from '@/lib/api'

const requestSchema = z.object({
  studentId: z.string().min(1, 'Select a student'),
  courseIds: z.array(z.string()).min(1, 'Select at least one course'),
})

const NOT_SELECTED = 'notSelected'
const NOT_STARTED = 'notStarted'
const optionLabel = (value) =>
  value === NOT_SELECTED ? 'Not selected' : (SETTLEMENT_OPTION_LABELS[value] ?? value)
const settlementLabel = (value) =>
  value === NOT_STARTED ? 'Not started' : (SETTLEMENT_STATUS_LABELS[value] ?? value)
const formatDateTime = (value) =>
  value
    ? new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(
        new Date(value),
      )
    : '—'

// Req 87: a response note, required to reject and optional to approve (as in req 69).
const decisionSchema = (type) =>
  z.object({
    note:
      type === 'reject'
        ? z.string().trim().min(1, 'Give a response note when rejecting').max(1000)
        : z.string().trim().max(1000),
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
  // Req 83: the chosen student's courses, without the ones they already passed.
  const [studentCourses, setStudentCourses] = useState(null)

  const chooseStudent = async (form, studentId) => {
    form.setValue('studentId', studentId, { shouldValidate: true })
    form.setValue('courseIds', [])
    setStudentCourses(null)
    try {
      const { data } = await api.get('/extra-hours-requests/options', {
        params: { student: studentId },
      })
      setStudentCourses(data?.courses ?? [])
    } catch (error) {
      toast.error(getErrorMessage(error))
    }
  }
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
        // Name and student ID, so the search finds either (req 85).
        accessorFn: (row) => `${row.student?.fullName ?? ''} ${row.student?.studentId ?? ''}`,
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
        accessorFn: (row) => row.settlementOption ?? NOT_SELECTED,
        header: 'Settlement option',
        cell: ({ getValue }) => optionLabel(getValue()),
      },
      {
        id: 'settlementStatus',
        accessorFn: (row) => row.settlementStatus ?? NOT_STARTED,
        header: 'Settlement status',
        cell: ({ getValue }) => settlementLabel(getValue()),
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
              onClick={(event) => {
                // Don't also open the row's details.
                event.stopPropagation()
                setAction({ type: 'withdraw', request: row.original })
              }}
            >
              Withdraw
            </Button>
          ) : (
            <div className="flex gap-2">
              <Button
                size="sm"
                onClick={(event) => {
                  // Don't also open the row's details.
                  event.stopPropagation()
                  setAction({ type: 'approve', request: row.original })
                }}
              >
                Approve
              </Button>
              <Button
                size="sm"
                variant="destructive"
                onClick={(event) => {
                  // Don't also open the row's details.
                  event.stopPropagation()
                  setAction({ type: 'reject', request: row.original })
                }}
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

  const confirmWithdraw = async () => {
    await api.patch(`/extra-hours-requests/${action.request._id}/withdraw`, {})
    await load()
  }

  const submitDecision = async ({ note }) => {
    await api.patch(`/extra-hours-requests/${action.request._id}/decision`, {
      decision:
        action.type === 'approve' ? EXTRA_HOURS_DECISION.APPROVED : EXTRA_HOURS_DECISION.REJECTED,
      note,
    })
    await load()
  }

  const deciding = action?.type === 'approve' || action?.type === 'reject'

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
        actions={
          advisor && (
            <Button
              onClick={() => {
                setStudentCourses(null)
                setCreateOpen(true)
              }}
            >
              New request
            </Button>
          )
        }
      />
      <DataTable
        columns={columns}
        data={requests}
        loading={loading}
        searchPlaceholder="Search by student ID, name or reference"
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
            options: [...new Set(requests.map((r) => r.settlementOption ?? NOT_SELECTED))].map(
              (value) => ({ value, label: optionLabel(value) }),
            ),
          },
          {
            column: 'settlementStatus',
            label: 'Settlement status',
            options: [...new Set(requests.map((r) => r.settlementStatus ?? NOT_STARTED))].map(
              (value) => ({ value, label: settlementLabel(value) }),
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
                  <Select value={field.value} onValueChange={(value) => chooseStudent(form, value)}>
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Select a student" />
                    </SelectTrigger>
                    {/* As wide as the field; a long name is cut with "…" (full name on hover). */}
                    <SelectContent
                      position="popper"
                      className="max-w-(--radix-select-trigger-width)"
                    >
                      {options.students.map((student) => (
                        <SelectItem
                          key={student._id}
                          value={student._id}
                          title={`${student.fullName} (${student.studentId})`}
                        >
                          <span className="truncate">
                            {student.fullName} ({student.studentId})
                          </span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </FormField>
              <FormField form={form} name="courseIds" label="Courses">
                {(field) => (
                  <div className="max-h-56 space-y-2 overflow-y-auto rounded-md border p-3">
                    {!studentCourses && (
                      <p className="text-sm text-muted-foreground">
                        Choose a student to see the courses they can still take.
                      </p>
                    )}
                    {(studentCourses ?? []).map((course) => (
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
                    <p className="pt-1 text-sm text-muted-foreground">
                      Requested hours:{' '}
                      {(studentCourses ?? [])
                        .filter((course) => field.value.includes(course._id))
                        .reduce((sum, course) => sum + course.creditHours, 0)}
                    </p>
                  </div>
                )}
              </FormField>
            </>
          )}
        </FormDialog>
      )}
      <ConfirmDialog
        open={action?.type === 'withdraw'}
        onOpenChange={(open) => !open && setAction(null)}
        title={`Withdraw ${action?.request?.reference}?`}
        description="The coordinator will no longer see it as pending. This can't be undone."
        confirmLabel="Withdraw"
        destructive
        successMessage="Request withdrawn"
        onConfirm={confirmWithdraw}
      />
      {deciding && (
        <FormDialog
          key={`${action.type}-${action.request._id}`}
          open
          onOpenChange={(open) => !open && setAction(null)}
          title={`${action.type === 'approve' ? 'Approve' : 'Reject'} ${action.request.reference}?`}
          description={
            action.type === 'approve'
              ? `${action.request.student?.fullName} can then pay EGP ${action.request.totalAmount} now or defer it to the next installment. The hours become usable only after settlement.`
              : `The advisor sees your note. ${action.request.student?.fullName} gets no extra hours from this request.`
          }
          schema={decisionSchema(action.type)}
          defaultValues={{ note: '' }}
          submitLabel={action.type === 'approve' ? 'Approve' : 'Reject'}
          successMessage={action.type === 'approve' ? 'Request approved' : 'Request rejected'}
          onSubmit={submitDecision}
        >
          {(form) => (
            <FormField
              form={form}
              name="note"
              label={action.type === 'reject' ? 'Response note' : 'Response note (optional)'}
            >
              {(field) => <Textarea rows={3} maxLength={1000} {...field} />}
            </FormField>
          )}
        </FormDialog>
      )}
      <Dialog
        open={Boolean(selectedRequest)}
        onOpenChange={(open) => !open && setSelectedRequest(null)}
      >
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Request {selectedRequest?.reference}</DialogTitle>
            <DialogDescription>
              Submitted{' '}
              {selectedRequest?.createdAt ? formatDateTime(selectedRequest.createdAt) : '—'}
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
                value={settlementLabel(selectedRequest.settlementStatus ?? NOT_STARTED)}
              />
              <Detail
                label="Settlement option"
                value={optionLabel(selectedRequest.settlementOption ?? NOT_SELECTED)}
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
                  <span>
                    Total · {selectedRequest.totalHours}{' '}
                    {selectedRequest.totalHours === 1 ? 'hour' : 'hours'}
                  </span>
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
