import { useEffect, useMemo, useState } from 'react'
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
  SETTLEMENT_OPTION_LABELS,
  SETTLEMENT_OPTIONS,
} from '@/constants'
import { buildFinancialRecordsCsv } from './financial-records-csv'
import { formatRecordDate, paymentTone, toLocalDateInputValue } from './financial-records-format'

// Owner: Arwa. Extra-hours financial records for Coordinators and Administrators:
// list (req 98), search by student ID, request ID or reference (99), filter by date,
// settlement option and status (100), open a record (101) and export the filtered
// rows as CSV (127).

const mono = ({ getValue }) => <span className="font-mono">{getValue() || 'N/A'}</span>

const COLUMNS = [
  { accessorKey: 'studentId', header: 'Student ID', cell: mono },
  { accessorKey: 'student', header: 'Student' },
  { accessorKey: 'request', header: 'Request' },
  { accessorKey: 'requestId', header: 'Request ID', cell: mono },
  {
    accessorKey: 'amount',
    header: 'Amount',
    cell: ({ getValue }) => `EGP ${getValue()?.toLocaleString()}`,
  },
  {
    accessorKey: 'settlementOption',
    header: 'Settlement',
    cell: ({ getValue }) => SETTLEMENT_OPTION_LABELS[getValue()] ?? getValue(),
  },
  { accessorKey: 'transactionReference', header: 'Transaction reference', cell: mono },
  { accessorKey: 'deferredReference', header: 'Deferred reference', cell: mono },
  {
    accessorKey: 'date',
    header: 'Date',
    cell: ({ getValue }) => formatRecordDate(getValue()),
  },
  {
    accessorKey: 'status',
    header: 'Status',
    cell: ({ getValue }) => (
      <StatusBadge label={PAYMENT_STATUS_LABELS[getValue()]} tone={paymentTone(getValue())} />
    ),
  },
]

const options = (values, labels) =>
  Object.values(values).map((value) => ({ value, label: labels[value] }))

const FILTERS = [
  {
    column: 'settlementOption',
    label: 'Settlement',
    options: options(SETTLEMENT_OPTIONS, SETTLEMENT_OPTION_LABELS),
  },
  { column: 'status', label: 'Status', options: options(PAYMENT_STATUS, PAYMENT_STATUS_LABELS) },
]

function exportFinancialRecords(records) {
  const csv = buildFinancialRecordsCsv(records)
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')

  try {
    link.href = url
    link.download = 'financial-records.csv'
    document.body.appendChild(link)
    link.click()
  } finally {
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  toast.success(`Exported ${records.length} ${records.length === 1 ? 'record' : 'records'}`)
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

  // The date filter (req 100) narrows the rows before the table's own search and filters.
  const dateFilteredRecords = useMemo(
    () =>
      selectedDate
        ? records.filter((record) => toLocalDateInputValue(record.date) === selectedDate)
        : records,
    [records, selectedDate],
  )

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Financial records" />
      {error ? (
        <div className="rounded-xl border bg-card">
          <EmptyState title="Financial records could not be loaded" description={error} />
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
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
              <Button type="button" variant="ghost" onClick={() => setSelectedDate('')}>
                Any date
              </Button>
            )}
          </div>
          <DataTable
            columns={COLUMNS}
            data={dateFilteredRecords}
            loading={loading}
            hiddenColumns={['studentId']}
            searchPlaceholder="Search by student ID, request ID or reference"
            filters={FILTERS}
            onRowClick={(record) => navigate(`/financial-records/${record._id}`)}
            emptyState={
              selectedDate
                ? {
                    title: 'No records on this date',
                    description: 'Choose another date or show any date.',
                  }
                : {
                    title: 'No financial records yet',
                    description: 'Records appear once a student pays or defers extra hours.',
                  }
            }
            toolbar={({ matchingRows }) => (
              <Button
                type="button"
                variant="outline"
                disabled={loading || matchingRows.length === 0}
                onClick={() => exportFinancialRecords(matchingRows)}
              >
                Export CSV
              </Button>
            )}
          />
        </>
      )}
    </div>
  )
}
