import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { toast } from 'sonner'
import api, { getErrorMessage } from '@/lib/api'
import ConfirmDialog from '@/components/ConfirmDialog'
import EmptyState from '@/components/EmptyState'
import PageHeader from '@/components/PageHeader'
import StatusBadge from '@/components/StatusBadge'
import StudentId from '@/components/StudentId'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { PAYMENT_STATUS_LABELS, SETTLEMENT_OPTION_LABELS } from '@/constants'
import { formatRecordDate, paymentTone } from './financial-records-format'

// Owner: Arwa (reqs 101–102). One extra-hours financial record, opened from the list.

const REVERSAL_ACTIONS = {
  refund: {
    label: 'Refund to wallet',
    title: 'Refund this payment?',
    describe: (amount) => `${amount} will be credited to the student's wallet.`,
  },
  cancelDeferredCharge: {
    label: 'Cancel deferred charge',
    title: 'Cancel this deferred charge?',
    describe: (amount) =>
      `${amount} will be removed from the next installment. The wallet balance will stay the same.`,
  },
}

function Detail({ label, children }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium">{children || 'N/A'}</dd>
    </div>
  )
}

// Course-style identifiers use the mono font; empty values fall back to N/A.
const mono = (value) => value && <span className="font-mono">{value}</span>

export default function FinancialRecordDetailsPage() {
  const { id } = useParams()
  return <FinancialRecordDetails key={id} id={id} />
}

function FinancialRecordDetails({ id }) {
  const [record, setRecord] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [confirmation, setConfirmation] = useState(null)

  useEffect(() => {
    const controller = new AbortController()

    async function fetchRecord() {
      try {
        const { data } = await api.get(`/financial-records/${id}`, { signal: controller.signal })
        if (!controller.signal.aborted) setRecord(data)
      } catch (err) {
        if (controller.signal.aborted) return
        const message = getErrorMessage(err, 'Could not load this financial record')
        setError(message)
        toast.error(message)
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }
    fetchRecord()
    return () => controller.abort()
  }, [id])

  async function confirmReversal() {
    const { data, message } = await api.post(`/financial-records/${id}/reverse`, {
      action: confirmation,
    })
    setRecord((current) => ({
      ...current,
      status: data.status,
      reversedAt: data.reversedAt,
      reversalAction: null,
    }))
    toast.success(message)
  }

  const breadcrumbs = [{ label: 'Financial records', to: '/financial-records' }]

  if (loading) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Financial record details" breadcrumbs={breadcrumbs} />
        <Skeleton className="h-96 w-full" />
      </div>
    )
  }

  if (error || !record) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Financial record details" breadcrumbs={breadcrumbs} />
        <div className="rounded-xl border bg-card">
          <EmptyState
            title="This record couldn't be loaded"
            description={error || 'Financial record not found'}
            action={
              <Button asChild variant="outline">
                <Link to="/financial-records">Back to financial records</Link>
              </Button>
            }
          />
        </div>
      </div>
    )
  }

  const amount = `EGP ${record.amount?.toLocaleString()}`
  const reversal = REVERSAL_ACTIONS[record.reversalAction]
  const confirmationAction = REVERSAL_ACTIONS[confirmation]

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Financial record details"
        breadcrumbs={breadcrumbs}
        actions={
          reversal && (
            <Button
              type="button"
              variant="destructive"
              onClick={() => setConfirmation(record.reversalAction)}
            >
              {reversal.label}
            </Button>
          )
        }
      />

      <dl className="grid gap-x-6 gap-y-5 rounded-xl border bg-card p-5 sm:grid-cols-2 lg:grid-cols-3">
        <Detail label="Student ID">
          {record.studentId && <StudentId studentId={record.studentId} />}
        </Detail>
        <Detail label="Student">{record.student}</Detail>
        <Detail label="Request">{record.request}</Detail>
        <Detail label="Request ID">{mono(record.requestId)}</Detail>
        <Detail label="Amount">{amount}</Detail>
        <Detail label="Settlement option">
          {SETTLEMENT_OPTION_LABELS[record.settlementOption] ?? record.settlementOption}
        </Detail>
        <Detail label="Transaction reference">{mono(record.transactionReference)}</Detail>
        <Detail label="Deferred reference">{mono(record.deferredReference)}</Detail>
        <Detail label="Date">{formatRecordDate(record.date)}</Detail>
        <Detail label="Status">
          <StatusBadge
            label={PAYMENT_STATUS_LABELS[record.status] ?? record.status}
            tone={paymentTone(record.status)}
          />
        </Detail>
        {record.reversedAt && (
          <Detail label="Reversal date">{formatRecordDate(record.reversedAt)}</Detail>
        )}
      </dl>

      {confirmationAction && (
        <ConfirmDialog
          open
          onOpenChange={(open) => {
            if (!open) setConfirmation(null)
          }}
          title={confirmationAction.title}
          description={`${confirmationAction.describe(amount)} The extra hours will be revoked and linked courses will be removed from the student's schedule. If the schedule is processed, reopen it first.`}
          confirmLabel={confirmationAction.label}
          destructive
          onConfirm={confirmReversal}
        />
      )}
    </div>
  )
}
