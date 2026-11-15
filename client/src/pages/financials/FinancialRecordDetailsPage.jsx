import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { toast } from 'sonner'
import api, { getErrorMessage } from '@/lib/api'
import EmptyState from '@/components/EmptyState'
import PageHeader from '@/components/PageHeader'
import StatusBadge from '@/components/StatusBadge'
import StudentId from '@/components/StudentId'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { PAYMENT_STATUS_LABELS, SETTLEMENT_OPTION_LABELS } from '@/constants'
import { formatRecordDate, paymentTone } from './financial-records-format'

// Owner: Arwa (req 101). One extra-hours financial record, opened from the list.

function Detail({ label, children }) {
  return (
    <div className="flex flex-col gap-1 border-b py-3 last:border-b-0">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium">{children || 'N/A'}</dd>
    </div>
  )
}

// Course-style identifiers use the mono font; empty values fall back to N/A.
const mono = (value) => value && <span className="font-mono">{value}</span>

export default function FinancialRecordDetailsPage() {
  const { id } = useParams()
  const [record, setRecord] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  useEffect(() => {
    async function fetchRecord() {
      try {
        setLoading(true)
        setError(null)
        const { data } = await api.get(`/financial-records/${id}`)
        setRecord(data)
      } catch (err) {
        const message = getErrorMessage(err, 'Could not load this financial record')
        setError(message)
        toast.error(message)
      } finally {
        setLoading(false)
      }
    }
    fetchRecord()
  }, [id])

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

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Financial record details" breadcrumbs={breadcrumbs} />

      <dl className="rounded-xl border bg-card px-5">
        <Detail label="Student ID">
          {record.studentId && <StudentId studentId={record.studentId} />}
        </Detail>
        <Detail label="Student">{record.student}</Detail>
        <Detail label="Request">{record.request}</Detail>
        <Detail label="Request ID">{mono(record.requestId)}</Detail>
        <Detail label="Amount">EGP {record.amount?.toLocaleString()}</Detail>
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
      </dl>
    </div>
  )
}
