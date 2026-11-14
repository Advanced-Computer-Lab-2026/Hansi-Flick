import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
} from '@tanstack/react-table'
import { ArrowDown, ArrowUp, ArrowUpDown, Search, SearchX } from 'lucide-react'
import { toast } from 'sonner'
import api, { getErrorMessage } from '@/lib/api'
import EmptyState from '@/components/EmptyState'
import PageHeader from '@/components/PageHeader'
import StatusBadge from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  PAYMENT_STATUS,
  PAYMENT_STATUS_LABELS,
  SETTLEMENT_OPTIONS,
  SETTLEMENT_OPTION_LABELS,
} from '@/constants'
import { buildFinancialRecordsCsv } from './financial-records-csv'

const ALL = '__all__'
const PAGE_SIZE = 10
const FILTERS = [
  {
    column: 'settlementOption',
    label: 'Settlement',
    labels: SETTLEMENT_OPTION_LABELS,
    values: SETTLEMENT_OPTIONS,
  },
  { column: 'status', label: 'Status', labels: PAYMENT_STATUS_LABELS, values: PAYMENT_STATUS },
]
const COLUMNS = [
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

function toLocalDateInputValue(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''

  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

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
}

export default function FinancialRecordsPage() {
  const navigate = useNavigate()
  const [records, setRecords] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [selectedDate, setSelectedDate] = useState('')
  const [search, setSearch] = useState('')
  const [columnFilters, setColumnFilters] = useState([])
  const [sorting, setSorting] = useState([])
  const [pagination, setPagination] = useState({ pageIndex: 0, pageSize: PAGE_SIZE })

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

  const dateFilteredRecords = useMemo(
    () =>
      selectedDate
        ? records.filter((record) => toLocalDateInputValue(record.date) === selectedDate)
        : records,
    [records, selectedDate],
  )

  // TanStack Table returns non-memoizable functions.
  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    columns: COLUMNS,
    data: dateFilteredRecords,
    state: { globalFilter: search, columnFilters, sorting, pagination },
    onGlobalFilterChange: setSearch,
    onColumnFiltersChange: setColumnFilters,
    onSortingChange: setSorting,
    onPaginationChange: setPagination,
    defaultColumn: { filterFn: 'equals' },
    globalFilterFn: 'includesString',
    getColumnCanGlobalFilter: () => true,
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
  })

  const rows = table.getRowModel().rows
  const matchingRows = table.getPrePaginationRowModel().rows
  const hasFilters = Boolean(search || selectedDate || columnFilters.length)

  function clearFilters() {
    setSearch('')
    setSelectedDate('')
    setColumnFilters([])
    table.setPageIndex(0)
  }

  return (
    <div className="flex flex-col gap-6 p-6">
      <PageHeader title="Financial records" />
      {error ? (
        <EmptyState title="Financial records could not be loaded" description={error} />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative w-full sm:w-72">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                aria-label="Search financial records"
                placeholder="Search financial records..."
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                className="pl-9"
              />
            </div>
            {FILTERS.map(({ column, label, labels, values }) => (
              <Select
                key={column}
                value={table.getColumn(column).getFilterValue() ?? ALL}
                onValueChange={(value) =>
                  table.getColumn(column).setFilterValue(value === ALL ? undefined : value)
                }
              >
                <SelectTrigger className="h-9 w-auto min-w-40 bg-card" aria-label={label}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All {label.toLowerCase()}</SelectItem>
                  {Object.values(values).map((value) => (
                    <SelectItem key={value} value={value}>
                      {labels[value]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ))}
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
            </div>
            {hasFilters && (
              <Button type="button" variant="ghost" onClick={clearFilters}>
                Clear filters
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              className="ml-auto"
              disabled={loading || matchingRows.length === 0}
              onClick={() => exportFinancialRecords(matchingRows.map((row) => row.original))}
            >
              Export CSV
            </Button>
          </div>

          <Table className="border-t border-foreground" aria-label="Financial records">
            <TableHeader>
              {table.getHeaderGroups().map((group) => (
                <TableRow key={group.id}>
                  {group.headers.map((header) => {
                    const sort = header.column.getIsSorted()
                    const SortIcon =
                      sort === 'asc' ? ArrowUp : sort === 'desc' ? ArrowDown : ArrowUpDown

                    return (
                      <TableHead
                        key={header.id}
                        scope="col"
                        aria-sort={{ asc: 'ascending', desc: 'descending' }[sort] ?? 'none'}
                      >
                        <button
                          type="button"
                          className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                          onClick={header.column.getToggleSortingHandler()}
                        >
                          {flexRender(header.column.columnDef.header, header.getContext())}
                          <SortIcon className="size-3" aria-hidden="true" />
                        </button>
                      </TableHead>
                    )
                  })}
                </TableRow>
              ))}
            </TableHeader>
            <TableBody>
              {loading
                ? Array.from({ length: 5 }, (_, index) => (
                    <TableRow key={index}>
                      {COLUMNS.map(({ accessorKey }) => (
                        <TableCell key={accessorKey}>
                          <Skeleton className="h-4 w-full max-w-40" />
                        </TableCell>
                      ))}
                    </TableRow>
                  ))
                : rows.map((row) => {
                    const openRecord = () => navigate(`/financial-records/${row.original._id}`)

                    return (
                      <TableRow
                        key={row.id}
                        className="cursor-pointer focus-visible:bg-muted"
                        tabIndex={0}
                        onClick={openRecord}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') openRecord()
                        }}
                      >
                        {row.getVisibleCells().map((cell) => (
                          <TableCell key={cell.id}>
                            {flexRender(cell.column.columnDef.cell, cell.getContext())}
                          </TableCell>
                        ))}
                      </TableRow>
                    )
                  })}
            </TableBody>
          </Table>

          {!loading && matchingRows.length === 0 && (
            <EmptyState
              icon={hasFilters ? SearchX : undefined}
              title={hasFilters ? 'No matches' : 'No financial records found'}
              description={
                hasFilters
                  ? 'Nothing matches your search and filters.'
                  : 'There are no financial records yet.'
              }
              action={
                hasFilters && (
                  <Button type="button" variant="outline" onClick={clearFilters}>
                    Clear filters
                  </Button>
                )
              }
            />
          )}

          {!loading && matchingRows.length > PAGE_SIZE && (
            <div className="flex items-center justify-between gap-4 text-sm text-muted-foreground">
              <span>
                Showing {pagination.pageIndex * PAGE_SIZE + 1}–
                {Math.min((pagination.pageIndex + 1) * PAGE_SIZE, matchingRows.length)} of{' '}
                {matchingRows.length}
              </span>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => table.previousPage()}
                  disabled={!table.getCanPreviousPage()}
                >
                  Previous
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => table.nextPage()}
                  disabled={!table.getCanNextPage()}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}
