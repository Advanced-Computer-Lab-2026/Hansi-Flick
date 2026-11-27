import { Clock, History } from 'lucide-react'
import StatusBadge from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { EXTRA_HOURS_DECISION_LABELS, SETTLEMENT_STATUS_LABELS } from '@/constants'

const hoursLabel = (hours) => `${hours} ${hours === 1 ? 'hour' : 'hours'}`

const DATE_TIME_FORMAT = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeStyle: 'short',
})

function formatDateTime(value) {
  return value ? DATE_TIME_FORMAT.format(new Date(value)) : '—'
}

function resolveStatusLabel(status) {
  return SETTLEMENT_STATUS_LABELS[status] ?? EXTRA_HOURS_DECISION_LABELS[status] ?? status
}

function resolveStatusTone(status) {
  switch (status) {
    case 'approved':
    case 'paid':
      return 'success'
    case 'awaitingPaymentChoice':
    case 'pending':
      return 'warning'
    case 'deferredToNextInstallment':
      return 'info'
    case 'failed':
    case 'rejected':
      return 'danger'
    case 'cancelled':
    case 'refunded':
    case 'withdrawn':
    default:
      return 'neutral'
  }
}

export default function RequestHistoryDialog({ open, onOpenChange, request }) {
  if (!request) return null

  const historyEntries = [...(request.history ?? [])].sort(
    (a, b) => new Date(b.at) - new Date(a.at),
  )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader className="pr-8">
          <div className="flex items-center gap-2">
            <History className="size-5 text-primary" aria-hidden="true" />
            <DialogTitle className="text-xl">
              Request Status History ·{' '}
              <span className="whitespace-nowrap">{request.reference}</span>
            </DialogTitle>
          </div>
          <DialogDescription>
            Audit trail of coordinator decisions and settlement lifecycle status changes.
          </DialogDescription>
        </DialogHeader>

        {/* Current Summary */}
        <div className="rounded-lg border bg-card p-3.5 text-sm">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <span className="text-xs text-muted-foreground">Coordinator decision</span>
              <div className="mt-1">
                <StatusBadge
                  label={resolveStatusLabel(request.decision)}
                  tone={resolveStatusTone(request.decision)}
                />
              </div>
            </div>
            <div>
              <span className="text-xs text-muted-foreground">Settlement status</span>
              <div className="mt-1">
                <StatusBadge
                  label={resolveStatusLabel(request.settlementStatus || 'Not settled')}
                  tone={resolveStatusTone(request.settlementStatus)}
                />
              </div>
            </div>
            <div className="sm:col-span-2">
              <span className="text-xs text-muted-foreground">Total credit hours</span>
              <p className="mt-1 font-mono font-medium">
                {hoursLabel(request.totalHours)} ({request.totalAmount?.toFixed(2)} EGP)
              </p>
            </div>
          </div>
        </div>

        {/* Timeline */}
        <div className="mt-2 flex flex-col gap-3">
          <h4 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
            Timeline of events
          </h4>
          {historyEntries.length === 0 ? (
            <p className="text-sm text-muted-foreground">No history entries recorded yet.</p>
          ) : (
            <div className="relative border-l border-border pl-4">
              {historyEntries.map((entry, index) => {
                const actorName =
                  entry.by?.fullName ||
                  entry.by?.email ||
                  (entry.by?.role ? `Staff (${entry.by.role})` : 'System')
                return (
                  <div key={index} className="mb-4 last:mb-0">
                    <div className="absolute -left-1.5 mt-1.5 size-3 rounded-full border border-background bg-muted-foreground" />
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge
                        label={resolveStatusLabel(entry.status)}
                        tone={resolveStatusTone(entry.status)}
                      />
                      <span className="text-xs text-muted-foreground">
                        by <strong className="font-medium text-foreground">{actorName}</strong>
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                      <Clock className="size-3" aria-hidden="true" />
                      <span>{formatDateTime(entry.at)}</span>
                    </div>
                    {entry.note && (
                      <p className="mt-1 rounded bg-muted/50 p-2 text-xs text-foreground italic">
                        "{entry.note}"
                      </p>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>

        <DialogFooter className="mt-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
