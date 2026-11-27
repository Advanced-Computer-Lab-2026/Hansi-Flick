import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'react-router'
import { toast } from 'sonner'
import { z } from 'zod'
import EmptyState from '@/components/EmptyState'
import PageHeader from '@/components/PageHeader'
import StatusBadge from '@/components/StatusBadge'
import StudentId from '@/components/StudentId'
import FormDialog from '@/components/form/FormDialog'
import FormField from '@/components/form/FormField'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import {
  DAY_LABELS,
  SLOT_CHANGE_STATUS,
  SLOT_CHANGE_STATUS_LABELS,
  SLOT_TYPE_LABELS,
  formatTimeRange,
} from '@/constants'
import api, { getErrorMessage } from '@/lib/api'
import { cn } from '@/lib/utils'
import StudentScheduleView from '@/pages/schedules/StudentScheduleView'
import { describeMeeting, formatDate } from '@/pages/schedules/schedule-helpers'

// Owner: Goda (reqs 47, 48). An Advisor or Coordinator opens one slot-change request,
// compares the current slot with every other group of the same type (seats left and
// clashes with the rest of the student's week), then approves with the exact
// replacement or rejects, with an optional note. Reached from the request list
// (Abdelrahman's page, reqs 43-46) at /slot-change-requests/:id.

const STATUS_TONES = {
  [SLOT_CHANGE_STATUS.PENDING]: 'warning',
  [SLOT_CHANGE_STATUS.APPROVED]: 'success',
  [SLOT_CHANGE_STATUS.REJECTED]: 'danger',
  [SLOT_CHANGE_STATUS.WITHDRAWN]: 'neutral',
}

const noteSchema = z.object({
  responseNote: z.string().trim().max(1000, 'Keep the note under 1000 characters'),
})

const slotName = (slot) => `${SLOT_TYPE_LABELS[slot.slotType]} ${slot.groupNumber}`
const selectionName = (slot, paired) =>
  paired ? `${slotName(slot)} and ${slotName(paired)}` : slotName(slot)
const selectionMeetings = (slot, paired) => [...slot.meetings, ...(paired?.meetings ?? [])]

export default function SlotChangeReviewPage() {
  const { id } = useParams()
  const [data, setData] = useState(null)
  const [failed, setFailed] = useState(false)
  const [selected, setSelected] = useState(null)
  const [dialog, setDialog] = useState(null) // 'approve' | 'reject'

  const load = useCallback(() => {
    api
      .get(`/slot-change-requests/${id}/review`)
      .then(({ data: result }) => {
        setData(result)
        setFailed(false)
      })
      .catch((error) => {
        toast.error(getErrorMessage(error))
        setFailed(true)
      })
  }, [id])

  useEffect(() => {
    load()
  }, [load])

  const request = data?.request
  const choice = data?.alternatives.find((slot) => slot._id === selected)
  const breadcrumbs = [{ label: 'Slot-change requests', to: '/slot-change-requests' }]

  if (failed && !data) {
    return (
      <>
        <PageHeader title="Slot-change request" breadcrumbs={breadcrumbs} />
        <div className="rounded-xl border bg-card">
          <EmptyState
            title="This request couldn't be loaded"
            description="It may not exist, or it belongs to a student you don't advise."
          />
        </div>
      </>
    )
  }

  if (!data) {
    return (
      <>
        <PageHeader title="Slot-change request" breadcrumbs={breadcrumbs} />
        <div className="flex flex-col gap-4">
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-72 w-full" />
        </div>
      </>
    )
  }

  // Why the request can't be decided, if it can't (shown instead of hiding the buttons).
  const blockedReason =
    request.status !== SLOT_CHANGE_STATUS.PENDING
      ? `This request is ${SLOT_CHANGE_STATUS_LABELS[request.status].toLowerCase()}`
      : !data.canDecide
        ? 'The schedule is no longer ready for student review'
        : null

  return (
    <>
      <PageHeader
        title={`${request.course.code} ${data.pairedCurrentSlot ? 'tutorial and lab' : SLOT_TYPE_LABELS[request.slotType].toLowerCase()} change`}
        breadcrumbs={breadcrumbs}
        meta={
          <>
            <span>{request.student.fullName}</span>
            <StudentId studentId={request.student.studentId} />
            <StatusBadge
              label={SLOT_CHANGE_STATUS_LABELS[request.status]}
              tone={STATUS_TONES[request.status]}
            />
            <span>Asked {formatDate(request.createdAt)}</span>
          </>
        }
        actions={
          <div className="flex flex-col items-end gap-1">
            <div className="flex gap-2">
              <Button
                variant="outline"
                disabled={Boolean(blockedReason)}
                onClick={() => setDialog('reject')}
              >
                Reject
              </Button>
              <Button
                disabled={Boolean(blockedReason) || !choice?.available}
                onClick={() => setDialog('approve')}
              >
                {choice ? `Approve ${selectionName(choice, choice.pairedSlot)}` : 'Approve'}
              </Button>
            </div>
            <span className="text-xs text-muted-foreground">
              {blockedReason ??
                (!choice
                  ? 'Choose a replacement below to approve'
                  : !choice.available
                    ? `${selectionName(choice, choice.pairedSlot)} has a clash or no seats left`
                    : null)}
            </span>
          </div>
        }
      />

      <div className="flex flex-col gap-6">
        <section className="grid gap-4 rounded-xl border bg-card p-5 sm:grid-cols-2">
          <Detail label="Course">
            <span className="font-mono">{request.course.code}</span> {request.course.name}
          </Detail>
          <Detail label="Advisor">{request.advisor?.fullName ?? 'Not assigned'}</Detail>
          <Detail
            label={
              request.status === SLOT_CHANGE_STATUS.APPROVED ? 'Original slot' : 'Current slot'
            }
          >
            {data.currentSlot ? (
              <>
                {selectionName(data.currentSlot, data.pairedCurrentSlot)}:{' '}
                {selectionMeetings(data.currentSlot, data.pairedCurrentSlot)
                  .map(describeMeeting)
                  .join('; ')}
              </>
            ) : (
              'No longer exists'
            )}
          </Detail>
          <Detail label="Student's note">{request.preferenceNote || 'No note'}</Detail>
          {data.replacementSlot && (
            <Detail label="Approved replacement">
              {selectionName(data.replacementSlot, data.pairedReplacementSlot)}:{' '}
              {selectionMeetings(data.replacementSlot, data.pairedReplacementSlot)
                .map(describeMeeting)
                .join('; ')}
            </Detail>
          )}
          {request.decidedAt && (
            <Detail label="Response">
              {request.responseNote || 'No note'} · {request.decidedBy?.fullName},{' '}
              {formatDate(request.decidedAt)}
            </Detail>
          )}
        </section>

        {request.status === SLOT_CHANGE_STATUS.PENDING && (
          <section className="flex flex-col gap-3">
            <h2 className="font-display text-xl">
              Other{' '}
              {data.pairedCurrentSlot
                ? 'tutorial and lab'
                : SLOT_TYPE_LABELS[request.slotType].toLowerCase()}{' '}
              groups
            </h2>
            <p className="text-sm text-muted-foreground">
              Clashes are checked against every other slot in the student&apos;s week.
              {data.canDecide &&
                ' Select a group without clashes and with a seat left to approve it.'}
            </p>
            {data.alternatives.length === 0 ? (
              <div className="rounded-xl border bg-card">
                <EmptyState
                  title="No other groups"
                  description={`${request.course.code} has no other ${data.pairedCurrentSlot ? 'matching tutorial and lab' : SLOT_TYPE_LABELS[request.slotType].toLowerCase()} groups this term.`}
                />
              </div>
            ) : (
              <div className="rounded-xl border bg-card">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Group</TableHead>
                      <TableHead>Lecture group</TableHead>
                      <TableHead>Meetings</TableHead>
                      <TableHead>Seats left</TableHead>
                      <TableHead>Clashes</TableHead>
                      <TableHead />
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.alternatives.map((slot) => (
                      <TableRow key={slot._id} className={cn(selected === slot._id && 'bg-muted')}>
                        <TableCell className="font-medium">
                          {selectionName(slot, slot.pairedSlot)}
                        </TableCell>
                        <TableCell>{slot.lectureGroup ?? '–'}</TableCell>
                        <TableCell>
                          {selectionMeetings(slot, slot.pairedSlot).map((meeting, index) => (
                            <div key={index}>{describeMeeting(meeting)}</div>
                          ))}
                        </TableCell>
                        <TableCell>
                          <span className={cn(slot.seatsLeft === 0 && 'text-danger-foreground')}>
                            {slot.seatsLeft} of {slot.maxCapacity}
                            {slot.pairedSlot && (
                              <div>
                                {slotName(slot.pairedSlot)}: {slot.pairedSlot.seatsLeft} of{' '}
                                {slot.pairedSlot.maxCapacity}
                              </div>
                            )}
                          </span>
                        </TableCell>
                        <TableCell>
                          {slot.groupConflict ? (
                            <span className="text-sm text-muted-foreground">
                              {slot.groupConflict}
                            </span>
                          ) : slot.clashes.length === 0 ? (
                            <StatusBadge label="No clash" tone="success" />
                          ) : (
                            slot.clashes.map((clash, index) => (
                              <div key={index} className="text-sm">
                                <span className="font-mono">{clash.courseCode}</span>{' '}
                                {SLOT_TYPE_LABELS[clash.slotType].toLowerCase()} {clash.groupNumber}
                                , {DAY_LABELS[clash.day]}{' '}
                                {formatTimeRange(clash.startTime, clash.endTime)}
                              </div>
                            ))
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            size="sm"
                            variant={selected === slot._id ? 'default' : 'outline'}
                            disabled={!data.canDecide || !slot.available}
                            onClick={() => setSelected(slot._id)}
                          >
                            {selected === slot._id ? 'Selected' : 'Select'}
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </section>
        )}

        <section className="flex flex-col gap-3">
          <h2 className="font-display text-xl">Student&apos;s week</h2>
          <StudentScheduleView studentId={request.student._id} key={data.request.status} />
        </section>
      </div>

      <FormDialog
        open={dialog !== null}
        onOpenChange={(next) => !next && setDialog(null)}
        title={
          dialog === 'approve' && choice
            ? `Approve ${selectionName(choice, choice.pairedSlot)}?`
            : 'Reject this request?'
        }
        description={
          dialog === 'approve' && choice
            ? `${request.student.fullName} moves from ${selectionName(data.currentSlot, data.pairedCurrentSlot)} to ${selectionName(choice, choice.pairedSlot)} (${selectionMeetings(choice, choice.pairedSlot).map(describeMeeting).join('; ')}). Seats and clashes are checked again. The schedule stays ready for student review.`
            : `${request.student.fullName} keeps ${data.currentSlot ? selectionName(data.currentSlot, data.pairedCurrentSlot) : 'the current slot'}.`
        }
        schema={noteSchema}
        defaultValues={{ responseNote: '' }}
        submitLabel={dialog === 'approve' ? 'Approve request' : 'Reject request'}
        successMessage={dialog === 'approve' ? 'Request approved' : 'Request rejected'}
        onSubmit={async (values) => {
          const { data: result } = await api.post(`/slot-change-requests/${id}/decision`, {
            decision:
              dialog === 'approve' ? SLOT_CHANGE_STATUS.APPROVED : SLOT_CHANGE_STATUS.REJECTED,
            replacementSlot: dialog === 'approve' ? selected : undefined,
            responseNote: values.responseNote,
          })
          setData(result)
          setSelected(null)
        }}
      >
        {(form) => (
          <FormField form={form} name="responseNote" label="Note to the student (optional)">
            {(field) => <Textarea rows={3} {...field} />}
          </FormField>
        )}
      </FormDialog>
    </>
  )
}

function Detail({ label, children }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="text-sm">{children}</span>
    </div>
  )
}
