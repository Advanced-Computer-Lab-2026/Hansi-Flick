import { useEffect, useState } from 'react'
import { z } from 'zod'
import { toast } from 'sonner'
import ConfirmDialog from '@/components/ConfirmDialog'
import DataTable from '@/components/DataTable'
import EmptyState from '@/components/EmptyState'
import StatusBadge from '@/components/StatusBadge'
import FormDialog from '@/components/form/FormDialog'
import FormField from '@/components/form/FormField'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import api, { getErrorMessage } from '@/lib/api'

const reopenSchema = z.object({
  reason: z.string().trim().min(1, 'Provide a reopening reason').max(1000),
})
const issueColumns = [
  {
    accessorKey: 'courseCode',
    header: 'Course',
    cell: ({ getValue }) => <span className="font-mono">{getValue() ?? 'Schedule'}</span>,
  },
  { accessorKey: 'message', header: 'Issue' },
  {
    id: 'stage',
    accessorFn: (issue) =>
      issue.stage === 'process' ? 'Before processing' : 'Before student review',
    header: 'Resolve',
  },
]
const labels = {
  ready: 'Ready for student review',
  process: 'Process schedule',
  reopen: 'Reopen schedule',
}

// Layal's reqs 79–82. This panel can also be placed in the workspace Schedule tab
// by its owner; currently the schedule builder is its live integration point.
export default function ScheduleProcessingPanel({
  studentId,
  termId,
  hasUnsavedChanges,
  onChanged,
}) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const [confirm, setConfirm] = useState(null)
  const [reopen, setReopen] = useState(false)
  const [busy, setBusy] = useState(false)
  const path = `/schedule-builder/students/${studentId}/processing`
  useEffect(() => {
    const controller = new AbortController()
    api
      .get(path, { params: { term: termId }, signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) setData(data)
      })
      .catch((failure) => {
        if (!controller.signal.aborted) {
          const message = getErrorMessage(failure, 'Could not validate this schedule')
          setError(message)
          toast.error(message)
        }
      })
    return () => controller.abort()
  }, [path, termId, retry])
  async function change(action, values = {}) {
    setBusy(true)
    try {
      const { data: saved } = await api.post(`${path}/${action}`, {
        term: termId,
        revision: data.revision,
        ...values,
      })
      setData(saved)
      onChanged()
    } catch (failure) {
      // Revalidate after a rejected action so new blockers are visible, not just
      // the first error toast. The server always rechecks at action time.
      setRetry((value) => value + 1)
      throw failure
    } finally {
      setBusy(false)
    }
  }
  function refresh() {
    setError('')
    setData(null)
    setRetry((value) => value + 1)
  }
  return (
    <section
      className="flex flex-col gap-5 rounded-xl border bg-card p-5"
      aria-labelledby="processing-title"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="processing-title" className="font-display text-2xl">
          Review and processing
        </h2>
        <Button variant="outline" disabled={busy || hasUnsavedChanges} onClick={refresh}>
          Check schedule
        </Button>
      </div>
      {hasUnsavedChanges && (
        <p role="status" className="rounded-lg bg-warning p-3 text-sm text-warning-foreground">
          Save or discard your course changes before validating or changing the schedule’s status.
        </p>
      )}
      {error ? (
        <EmptyState
          title="Could not check schedule"
          description={error}
          action={
            <Button variant="outline" onClick={refresh}>
              Try again
            </Button>
          }
        />
      ) : !data ? (
        <Skeleton className="h-32 w-full" />
      ) : !data.schedule ? (
        <EmptyState
          title="No draft schedule"
          description="Create a draft for this term before reviewing it."
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
            <StatusBadge status={data.schedule.status} />
            <span>Version {data.schedule.version}</span>
          </div>
          <DataTable
            columns={issueColumns}
            data={data.validation.issues}
            searchPlaceholder="Search validation issues"
            emptyState={{
              title: 'No validation issues',
              description: 'The saved schedule passes the current course, slot and credit checks.',
            }}
          />
          <div className="grid gap-4 md:grid-cols-3">
            {Object.entries(labels).map(([action, label]) => (
              <div key={action} className="flex flex-col gap-2">
                <Button
                  variant={action === 'reopen' ? 'outline' : 'default'}
                  disabled={busy || hasUnsavedChanges || !data.actions[action].allowed}
                  onClick={() => (action === 'reopen' ? setReopen(true) : setConfirm(action))}
                >
                  {label}
                </Button>
                {data.actions[action].reason && (
                  <p className="text-xs text-muted-foreground">{data.actions[action].reason}</p>
                )}
              </div>
            ))}
          </div>
        </>
      )}
      <ConfirmDialog
        open={Boolean(confirm)}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={
          confirm === 'ready'
            ? 'Make this schedule ready for student review?'
            : 'Process this schedule?'
        }
        description={
          confirm === 'ready'
            ? 'The student will be able to view the completed schedule and submit slot-change requests before processing.'
            : 'This finalizes the validated schedule. New pre-processing slot-change requests will no longer be allowed.'
        }
        confirmLabel={labels[confirm] ?? 'Confirm'}
        successMessage={
          confirm === 'ready' ? 'Schedule ready for student review' : 'Schedule processed'
        }
        onConfirm={() => change(confirm)}
      />
      <FormDialog
        open={reopen}
        onOpenChange={setReopen}
        title="Reopen schedule"
        description="The schedule returns to Draft and is hidden from the student until it is completed, validated and marked ready for review again. Your reason is recorded in the activity history."
        schema={reopenSchema}
        defaultValues={{ reason: '' }}
        submitLabel="Reopen schedule"
        successMessage="Schedule reopened"
        onSubmit={(values) => change('reopen', values)}
      >
        {(form) => (
          <FormField
            form={form}
            name="reason"
            label="Reason"
            description="Explain why the finalized schedule needs to change."
          >
            {(field) => <Textarea {...field} maxLength={1000} rows={4} />}
          </FormField>
        )}
      </FormDialog>
    </section>
  )
}
