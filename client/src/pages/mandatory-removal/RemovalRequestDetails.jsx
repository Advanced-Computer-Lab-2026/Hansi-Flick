import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import EmptyState from '@/components/EmptyState'
import StudentId from '@/components/StudentId'
import { Button } from '@/components/ui/button'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Skeleton } from '@/components/ui/skeleton'
import { SEASON_LABELS } from '@/constants'
import api, { getErrorMessage } from '@/lib/api'
import DecisionBadge from './DecisionBadge'
import { formatDateTime } from './removal-format'

// Owner: Mohy (req 68). One removal request's details in a side sheet. `actions` is
// the spot for req 69's approve/reject buttons; it renders in the sheet footer. Bump
// `version` to refetch after a change (req 69).
const EMPTY = '—'
const show = (value) => (value === null || value === undefined || value === '' ? EMPTY : value)

function Field({ label, children }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  )
}

export default function RemovalRequestDetails({ requestId, onClose, actions, version = 0 }) {
  const [state, setState] = useState({ id: null, request: null, error: '' })
  const [reload, setReload] = useState(0)
  const open = Boolean(requestId)
  const loading = open && state.id !== requestId && !state.error

  useEffect(() => {
    if (!requestId) return
    const controller = new AbortController()
    api
      .get(`/students/mandatory-removal-requests/${requestId}`, { signal: controller.signal })
      .then(({ data }) => setState({ id: requestId, request: data, error: '' }))
      .catch((err) => {
        if (controller.signal.aborted) return
        const message = getErrorMessage(err, 'Could not load this request')
        setState({ id: null, request: null, error: message })
        toast.error(message)
      })
    return () => controller.abort()
  }, [requestId, reload, version])

  const retry = () => {
    setState({ id: null, request: null, error: '' })
    setReload((value) => value + 1)
  }
  const request = state.id === requestId ? state.request : null

  return (
    <Sheet open={open} onOpenChange={(next) => !next && onClose()}>
      <SheetContent className="flex w-full flex-col gap-0 overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle className="font-display text-xl">
            {request ? (
              <>
                Removal of <span className="font-mono">{request.course?.code ?? EMPTY}</span>
              </>
            ) : (
              'Removal request'
            )}
          </SheetTitle>
          <SheetDescription>Mandatory-course removal request details</SheetDescription>
        </SheetHeader>

        <div className="flex-1 px-4 pb-4">
          {state.error ? (
            <div role="alert">
              <EmptyState
                title="Could not load this request"
                description={state.error}
                action={
                  <Button variant="outline" onClick={retry}>
                    Try again
                  </Button>
                }
              />
            </div>
          ) : loading || !request ? (
            <div className="flex flex-col gap-4" aria-busy="true">
              {Array.from({ length: 8 }, (_, index) => (
                <Skeleton key={index} className="h-10 w-full" />
              ))}
            </div>
          ) : (
            <div className="flex flex-col gap-6">
              <dl className="grid gap-4 sm:grid-cols-2">
                <Field label="Student">
                  {request.student ? (
                    <div className="flex flex-col gap-0.5">
                      <Link
                        to={`/students/${request.student._id}`}
                        className="text-primary underline-offset-4 hover:underline"
                      >
                        {request.student.fullName}
                      </Link>
                      <StudentId studentId={request.student.studentId} />
                    </div>
                  ) : (
                    EMPTY
                  )}
                </Field>
                <Field label="Course">
                  <span className="font-mono">{show(request.course?.code)}</span>{' '}
                  {request.course?.name && (
                    <span className="text-muted-foreground">{request.course.name}</span>
                  )}
                </Field>
                <Field label="Advisor">
                  {show(request.advisor?.fullName)}
                  {request.advisor?.email && (
                    <span className="block text-muted-foreground">{request.advisor.email}</span>
                  )}
                </Field>
                <Field label="Term">
                  {request.term
                    ? `${SEASON_LABELS[request.term.season] ?? request.term.season} ${request.term.academicYear}`
                    : EMPTY}
                </Field>
                <Field label="Status">
                  <DecisionBadge status={request.status} />
                </Field>
                <Field label="Submitted">{formatDateTime(request.createdAt)}</Field>
                <Field label="Reason">{show(request.reasonLabel)}</Field>
                <Field label="Decided">{formatDateTime(request.decidedAt)}</Field>
                <div className="sm:col-span-2">
                  <Field label="Reason note">
                    <span className="whitespace-pre-line">{show(request.explanation)}</span>
                  </Field>
                </div>
                <Field label="Decided by">{show(request.decidedBy?.fullName)}</Field>
                <div className="sm:col-span-2">
                  <Field label="Coordinator response note">
                    <span className="whitespace-pre-line">{show(request.responseNote)}</span>
                  </Field>
                </div>
              </dl>

              <section className="flex flex-col gap-3">
                <h3 className="font-display text-base">History</h3>
                {request.history.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No status changes recorded.</p>
                ) : (
                  <ol className="flex flex-col gap-3 border-l pl-4">
                    {request.history.map((entry, index) => (
                      <li key={index} className="flex flex-col gap-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <DecisionBadge status={entry.status} />
                          <span className="text-xs text-muted-foreground">
                            {formatDateTime(entry.at)} · {show(entry.by?.fullName)}
                          </span>
                        </div>
                        {entry.note && (
                          <p className="text-sm whitespace-pre-line text-muted-foreground">
                            {entry.note}
                          </p>
                        )}
                      </li>
                    ))}
                  </ol>
                )}
              </section>
            </div>
          )}
        </div>

        {/* Req 69 (Mohy): approve/reject actions are passed in through `actions`. */}
        {request && actions && <SheetFooter>{actions(request)}</SheetFooter>}
      </SheetContent>
    </Sheet>
  )
}
