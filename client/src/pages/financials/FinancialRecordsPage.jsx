import { useEffect, useState } from 'react'
import api from '@/lib/api'
import DataTable from '@/components/DataTable'
import PageHeader from '@/components/PageHeader'
import StatusBadge from '@/components/StatusBadge'

export default function FinancialRecordsPage() {
  const [records, setRecords] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  useEffect(() => {
    async function fetchRecords() {
      try {
        setLoading(true)
        const { data } = await api.get('/admin/financial-records')
        setRecords(data)
      } catch (err) {
        setError(err.message)
      } finally {
        setLoading(false)
      }
    }
    fetchRecords()
  }, [])

  const columns = [
    { accessorKey: 'studentId', header: 'Student ID' },
    { accessorKey: 'student', header: 'Student' },
    { accessorKey: 'request', header: 'Request' },
    { accessorKey: 'requestId', header: 'Request ID' },
    { 
      accessorKey: 'amount', 
      header: 'Amount', 
      cell: ({ getValue }) => `EGP ${getValue()?.toLocaleString()}` 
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
      cell: ({ getValue }) => new Date(getValue()).toLocaleDateString() 
    },
    { 
      accessorKey: 'status', 
      header: 'Status', 
      cell: ({ getValue }) => <StatusBadge status={getValue()} /> 
    },
  ]

  return (
    <div className="flex flex-col gap-6 p-6">
      <PageHeader title="Financial Records" />
      {error ? (
        <div className="p-4 text-red-500 bg-red-50 rounded-lg border border-red-200">{error}</div>
      ) : (
        <DataTable 
          columns={columns} 
          data={records} 
          loading={loading} 
          searchPlaceholder="Search financial records..."
          emptyState={{ title: 'No financial records found', description: 'All payments have been processed or no requests exist.' }}
        />
      )}
    </div>
  )
}
