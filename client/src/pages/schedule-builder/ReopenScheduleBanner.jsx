import { useEffect, useState } from 'react'
import { z } from 'zod'
import FormDialog from '@/components/form/FormDialog'
import FormField from '@/components/form/FormField'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { SCHEDULE_STATUS, SCHEDULE_STATUS_LABELS } from '@/constants'
import api from '@/lib/api'

const reopenSchema = z.object({
  reason: z.string().trim().min(1, 'Give a reason for reopening').max(1000),
})

// Owner: Layal. Shown at the top of every builder step when the schedule is no longer a
// draft, so the Advisor learns it is locked before changing anything, and can reopen it
// as a draft right here instead of at the last step.
//   <ReopenScheduleBanner studentId={id} termId={termId} status={schedule.status} onReopened={reload} />
export default function ReopenScheduleBanner({ studentId, termId, status, onReopened }) {
  const [reopening, setReopening] = useState(false)
  // The server says whether this user may reopen it (the assigned Advisor or a Coordinator).
  const [canReopen, setCanReopen] = useState(false)
  const path = `/schedule-builder/students/${studentId}/processing`
  const locked = status && status !== SCHEDULE_STATUS.DRAFT
  useEffect(() => {
    if (!locked) return
    const controller = new AbortController()
    api
      .get(path, { params: { term: termId }, signal: controller.signal })
      .then(({ data }) => !controller.signal.aborted && setCanReopen(data.actions.reopen.allowed))
      .catch(() => {})
    return () => controller.abort()
  }, [path, termId, locked])
  if (!locked) return null
  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-warning p-4 text-sm text-warning-foreground"
    >
      <p>
        This schedule is {SCHEDULE_STATUS_LABELS[status]?.toLowerCase() ?? status}, so it can't be
        changed.{canReopen && ' Reopen it as a draft to make changes.'}
      </p>
      {canReopen && (
        <Button variant="outline" size="sm" onClick={() => setReopening(true)}>
          Reopen as draft
        </Button>
      )}
      <FormDialog
        open={reopening}
        onOpenChange={setReopening}
        title="Reopen as draft?"
        description="The schedule goes back to Draft and is hidden from the student until it is marked ready for review again. Your reason is saved in the activity history."
        schema={reopenSchema}
        defaultValues={{ reason: '' }}
        submitLabel="Reopen as draft"
        successMessage="Schedule reopened as a draft"
        onSubmit={async (values) => {
          // The action needs the schedule's current revision, read just before.
          const { data } = await api.get(path, { params: { term: termId } })
          await api.post(`${path}/reopen`, {
            term: termId,
            revision: data.revision,
            reason: values.reason,
          })
          onReopened()
        }}
      >
        {(form) => (
          <FormField form={form} name="reason" label="Reason">
            {(field) => <Textarea {...field} maxLength={1000} rows={3} />}
          </FormField>
        )}
      </FormDialog>
    </div>
  )
}
