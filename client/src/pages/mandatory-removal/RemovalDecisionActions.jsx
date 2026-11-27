import { useState } from 'react'
import ConfirmDialog from '@/components/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { REQUEST_DECISION, REQUEST_DECISION_LABELS } from '@/constants'
import api from '@/lib/api'

// Owner: Mohy (req 69). The Coordinator approves or rejects a pending removal request
// from the details sheet. The note is required to reject and optional to approve; the
// server checks both again.
const NOTE_MAX = 1000

export default function RemovalDecisionActions({ request, onDecided }) {
  const [note, setNote] = useState('')
  const [confirming, setConfirming] = useState(null)
  const [noteError, setNoteError] = useState('')

  if (request.status !== REQUEST_DECISION.PENDING) {
    return (
      <p className="text-sm text-muted-foreground">
        Already {REQUEST_DECISION_LABELS[request.status]?.toLowerCase() ?? request.status}, so it
        can't be decided again.
      </p>
    )
  }

  const code = request.course?.code ?? 'this course'
  const student = request.student
    ? `${request.student.fullName} (${request.student.studentId})`
    : 'the student'
  const advisor = request.advisor?.fullName ?? 'The Advisor'
  const approving = confirming === REQUEST_DECISION.APPROVED

  const ask = (decision) => {
    if (decision === REQUEST_DECISION.REJECTED && !note.trim()) {
      setNoteError('Give a response note when rejecting')
      return
    }
    setNoteError('')
    setConfirming(decision)
  }

  return (
    <div className="flex w-full flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="removal-response-note">
          Response note (required to reject, optional to approve)
        </Label>
        <Textarea
          id="removal-response-note"
          rows={3}
          maxLength={NOTE_MAX}
          value={note}
          aria-invalid={Boolean(noteError)}
          onChange={(event) => {
            setNote(event.target.value)
            // The rejection hint is gone as soon as a note is typed.
            if (event.target.value.trim()) setNoteError('')
          }}
        />
        {noteError && (
          <p role="alert" className="text-sm text-danger-foreground">
            {noteError}
          </p>
        )}
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="outline" onClick={() => ask(REQUEST_DECISION.REJECTED)}>
          Reject
        </Button>
        <Button onClick={() => ask(REQUEST_DECISION.APPROVED)}>Approve</Button>
      </div>
      <ConfirmDialog
        open={Boolean(confirming)}
        onOpenChange={(open) => !open && setConfirming(null)}
        title={approving ? `Approve the removal of ${code}?` : `Reject the removal of ${code}?`}
        description={
          approving
            ? `${code} stops being mandatory for ${student} and is removed from their draft schedule for this term, if they have one. ${advisor} is notified. This can't be undone.`
            : `${code} stays mandatory for ${student}. ${advisor} is notified with your note. This can't be undone.`
        }
        confirmLabel={approving ? 'Approve removal' : 'Reject removal'}
        destructive={!approving}
        successMessage={approving ? 'Removal approved' : 'Removal rejected'}
        onConfirm={async () => {
          await api.patch(`/students/mandatory-removal-requests/${request._id}/decision`, {
            decision: confirming,
            ...(note.trim() ? { note: note.trim() } : {}),
          })
          setNote('')
          onDecided()
        }}
      />
    </div>
  )
}
