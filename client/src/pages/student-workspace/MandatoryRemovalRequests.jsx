import { useEffect, useState } from 'react'
import { z } from 'zod'
import DataTable from '@/components/DataTable'
import EmptyState from '@/components/EmptyState'
import StatusBadge from '@/components/StatusBadge'
import FormDialog from '@/components/form/FormDialog'
import FormField from '@/components/form/FormField'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { REQUEST_DECISION, REQUEST_DECISION_LABELS } from '@/constants'
import api, { getErrorMessage } from '@/lib/api'
import { formatDate } from '@/pages/mandatory-removal/removal-format'
import { toast } from 'sonner'

// Owner: Mohy (req 64). The assigned Advisor requests the removal of a mandatory
// course and gives the reason. The server checks every rule; this tab shows why a
// request can't be made instead of hiding the action.

const DECISION_TONES = {
  [REQUEST_DECISION.PENDING]: 'warning',
  [REQUEST_DECISION.APPROVED]: 'success',
  [REQUEST_DECISION.REJECTED]: 'danger',
}
const decisionBadge = (status) => (
  <StatusBadge label={REQUEST_DECISION_LABELS[status] ?? status} tone={DECISION_TONES[status]} />
)

const EXPLANATION_MAX = 1000
const schema = z.object({
  reason: z.string().min(1, 'Choose a reason'),
  explanation: z
    .string()
    .trim()
    .min(1, 'Explain why this course should be removed')
    .max(EXPLANATION_MAX, `Keep the explanation to ${EXPLANATION_MAX} characters`),
})

const codeCell = ({ getValue }) => <span className="font-mono">{getValue()}</span>

const requestColumns = [
  { accessorKey: 'course.code', header: 'Course code', cell: codeCell },
  { accessorKey: 'reasonLabel', header: 'Reason' },
  { accessorKey: 'explanation', header: 'Explanation' },
  {
    accessorKey: 'status',
    header: 'Status',
    cell: ({ getValue }) => decisionBadge(getValue()),
  },
  {
    accessorKey: 'createdAt',
    header: 'Submitted',
    cell: ({ getValue }) => formatDate(getValue()),
  },
]

export default function MandatoryRemovalRequests({ studentId }) {
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [reload, setReload] = useState(0)
  const [selected, setSelected] = useState(null)

  useEffect(() => {
    const controller = new AbortController()
    api
      .get(`/students/${studentId}/mandatory-removal-requests`, { signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) setResult(data)
      })
      .catch((err) => {
        if (controller.signal.aborted) return
        const message = getErrorMessage(err, 'Could not load removal requests')
        setError(message)
        toast.error(message)
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [studentId, reload])

  const refresh = () => {
    setLoading(true)
    setError('')
    setReload((value) => value + 1)
  }

  const canSubmit = result?.canSubmit ?? { allowed: false, reason: null }
  const candidateColumns = [
    { accessorKey: 'course.code', header: 'Course code', cell: codeCell },
    { accessorKey: 'course.name', header: 'Course name' },
    { accessorKey: 'course.creditHours', header: 'Credit hours' },
    {
      accessorKey: 'reasons',
      header: 'Record',
      enableSorting: false,
      cell: ({ getValue }) => (
        <div className="flex flex-wrap gap-2">
          {getValue().map((status) => (
            <StatusBadge key={status} status={status} />
          ))}
        </div>
      ),
    },
    {
      id: 'removal',
      header: 'Removal',
      enableSorting: false,
      cell: ({ row }) => {
        const candidate = row.original
        if (candidate.pending) return decisionBadge(REQUEST_DECISION.PENDING)
        if (!candidate.canRequest) return decisionBadge(candidate.removalStatus)
        return (
          <Button
            size="sm"
            variant="outline"
            disabled={!canSubmit.allowed}
            title={canSubmit.reason ?? undefined}
            onClick={() => setSelected(candidate)}
          >
            Request removal
          </Button>
        )
      },
    },
  ]

  if (error) {
    return (
      <div role="alert">
        <EmptyState
          title="Could not load removal requests"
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

  return (
    <div className="space-y-6">
      <p className="text-sm text-muted-foreground">
        Ask a Coordinator to remove a mandatory course: incorrect designation because of first- or
        second-makeup eligibility, or deferral when the student completed more than 157 hours or
        would take a restricted CS, Math or Physics pair in the same term.
      </p>
      {result && !canSubmit.allowed && canSubmit.reason && (
        <p className="rounded-lg bg-warning p-3 text-sm text-warning-foreground">
          {canSubmit.reason}
        </p>
      )}
      <section className="space-y-3">
        <h2 className="font-display text-lg">Mandatory courses</h2>
        <DataTable
          columns={candidateColumns}
          data={result?.candidates ?? []}
          loading={loading}
          searchPlaceholder="Search courses"
          emptyState={{
            title: 'No mandatory courses',
            description: 'This student has no unresolved failed or unattended courses.',
          }}
        />
      </section>
      <section className="space-y-3">
        <h2 className="font-display text-lg">Removal requests</h2>
        <DataTable
          columns={requestColumns}
          data={result?.requests ?? []}
          loading={loading}
          searchPlaceholder="Search requests"
          emptyState={{
            title: 'No removal requests',
            description: 'Requests you submit for this student appear here.',
          }}
        />
      </section>
      <FormDialog
        open={Boolean(selected)}
        onOpenChange={(open) => !open && setSelected(null)}
        title={`Request removal of ${selected?.course.code ?? ''}`}
        description="A Coordinator approves or rejects the request."
        schema={schema}
        defaultValues={{ reason: '', explanation: '' }}
        submitLabel="Submit request"
        successMessage="Removal request submitted"
        onSubmit={async (values) => {
          await api.post(`/students/${studentId}/mandatory-removal-requests`, {
            course: selected.course._id,
            term: result.term?._id,
            ...values,
          })
          refresh()
        }}
      >
        {(form) => (
          <>
            <FormField form={form} name="reason" label="Reason">
              {(field) => (
                <Select value={field.value} onValueChange={field.onChange}>
                  <SelectTrigger id={field.id} aria-invalid={field['aria-invalid']}>
                    <SelectValue placeholder="Choose a reason" />
                  </SelectTrigger>
                  <SelectContent>
                    {(result?.reasons ?? []).map((reason) => (
                      <SelectItem key={reason.value} value={reason.value}>
                        {reason.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </FormField>
            <FormField form={form} name="explanation" label="Explanation">
              {(field) => <Textarea rows={4} {...field} />}
            </FormField>
          </>
        )}
      </FormDialog>
    </div>
  )
}
