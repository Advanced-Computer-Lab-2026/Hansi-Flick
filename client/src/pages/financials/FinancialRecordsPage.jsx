import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import api, { getErrorMessage } from '@/lib/api'
import DataTable from '@/components/DataTable'
import EmptyState from '@/components/EmptyState'
import PageHeader from '@/components/PageHeader'
import StatusBadge from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  PAYMENT_STATUS,
  PAYMENT_STATUS_LABELS,
  SETTLEMENT_OPTIONS,
  SETTLEMENT_OPTION_LABELS,
} from '@/constants'

function toLocalDateInputValue(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''

  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export default function FinancialRecordsPage() {
  const navigate = useNavigate()
  const [records, setRecords] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [selectedDate, setSelectedDate] = useState('')

  useEffect(() => {
    async function fetchRecords() {
      try {
        setLoading(true)
        setError(null)
        const { data } = await api.get('/financial-records')
        setRecords(data)
      } catch (err) {
        const message = getErrorMessage(err, 'Could not load financial records')
        setError(message)
        toast.error(message)
      } finally {
        setLoading(false)
      }
    }
    fetchRecords()
  }, [])

  const visibleRecords = selectedDate
    ? records.filter((record) => toLocalDateInputValue(record.date) === selectedDate)
    : records

  const columns = [
    { accessorKey: 'studentId', header: 'Student ID' },
    { accessorKey: 'student', header: 'Student' },
    { accessorKey: 'request', header: 'Request' },
    { accessorKey: 'requestId', header: 'Request ID' },
    {
      accessorKey: 'amount',
      header: 'Amount',
      cell: ({ getValue }) => `EGP ${getValue()?.toLocaleString()}`,
    },
    { accessorKey: 'settlementOption', header: 'Settlement' },
    {
      accessorKey: 'transactionReference',
      header: 'Transaction reference',
      cell: ({ getValue }) => getValue() || 'N/A',
    },
    {
      accessorKey: 'deferredReference',
      header: 'Deferred reference',
      cell: ({ getValue }) => getValue() || 'N/A',
    },
    {
      accessorKey: 'date',
      header: 'Date',
      cell: ({ getValue }) => new Date(getValue()).toLocaleDateString('en-GB'),
    },
    {
      accessorKey: 'status',
      header: 'Status',
      cell: ({ getValue }) => <StatusBadge status={getValue()} />,
    },
  ]

  return (
    <div className="flex flex-col gap-6 p-6">
      <PageHeader title="Financial records" />
      {error ? (
        <EmptyState title="Financial records could not be loaded" description={error} />
      ) : (
        <DataTable
          columns={columns}
          data={visibleRecords}
          loading={loading}
          onRowClick={(record) => navigate(`/financial-records/${record._id}`)}
          searchPlaceholder="Search financial records..."
          toolbar={
            <div className="flex items-center gap-2">
              <label htmlFor="financial-record-date" className="text-sm text-muted-foreground">
                Date
              </label>
              <Input
                id="financial-record-date"
                type="date"
                value={selectedDate}
                onChange={(event) => setSelectedDate(event.target.value)}
                className="h-9 w-auto"
              />
              {selectedDate && (
                <Button variant="ghost" onClick={() => setSelectedDate('')}>
                  Clear date
                </Button>
              )}
            </div>
          }
          filters={[
            {
              column: 'settlementOption',
              label: 'Settlement',
              options: Object.values(SETTLEMENT_OPTIONS).map((value) => ({
                value,
                label: SETTLEMENT_OPTION_LABELS[value],
              })),
            },
            {
              column: 'status',
              label: 'Status',
              options: Object.values(PAYMENT_STATUS).map((value) => ({
                value,
                label: PAYMENT_STATUS_LABELS[value],
              })),
            },
          ]}
          emptyState={{
            title: 'No financial records found',
            description: 'All payments have been processed or no requests exist.',
          }}
        />
      )}
    </div>
  )
}
