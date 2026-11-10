import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import api from '@/lib/api'
import PageHeader from '@/components/PageHeader'
import StatusBadge from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'

function Detail({ label, children }) {
  return (
    <div className="flex flex-col gap-1 border-b py-3 last:border-b-0">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium">{children || 'N/A'}</dd>
    </div>
  )
}

export default function FinancialRecordDetailsPage() {
  const { id } = useParams()
  const [record, setRecord] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  useEffect(() => {
    async function fetchRecord() {
      try {
        setLoading(true)
        const { data } = await api.get(`/admin/financial-records/${id}`)
        setRecord(data)
      } catch (err) {
        setError(err.message)
      } finally {
        setLoading(false)
      }
    }
    fetchRecord()
  }, [id])

  const breadcrumbs = [{ label: 'Financial records', to: '/financial-records' }]

  if (loading) {
    return (
      <div className="flex flex-col gap-6 p-6">
        <PageHeader title="Financial record details" breadcrumbs={breadcrumbs} />
        <Skeleton className="h-96 w-full" />
      </div>
    )
  }

  if (error || !record) {
    return (
      <div className="flex flex-col gap-6 p-6">
        <PageHeader title="Financial record details" breadcrumbs={breadcrumbs} />
        <div className="flex flex-col gap-4 rounded-xl border bg-card p-6">
          <p className="text-sm text-danger">{error || 'Financial record not found'}</p>
          <Button asChild className="w-fit">
            <Link to="/financial-records">Back to financial records</Link>
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-6 p-6">
      <PageHeader
        title="Financial record details"
        breadcrumbs={breadcrumbs}
        actions={
          <Button asChild variant="outline">
            <Link to="/financial-records">Back to records</Link>
          </Button>
        }
      />

      <dl className="rounded-xl border bg-card px-5">
        <Detail label="Student ID">{record.studentId}</Detail>
        <Detail label="Student">{record.student}</Detail>
        <Detail label="Request">{record.request}</Detail>
        <Detail label="Request ID">{record.requestId}</Detail>
        <Detail label="Amount">EGP {record.amount?.toLocaleString()}</Detail>
        <Detail label="Settlement option">{record.settlementOption}</Detail>
        <Detail label="Transaction reference">{record.transactionReference}</Detail>
        <Detail label="Deferred reference">{record.deferredReference}</Detail>
        <Detail label="Date">
          {record.date ? new Date(record.date).toLocaleDateString('en-GB') : null}
        </Detail>
        <Detail label="Status">
          <StatusBadge status={record.status} />
        </Detail>
      </dl>
    </div>
  )
}
