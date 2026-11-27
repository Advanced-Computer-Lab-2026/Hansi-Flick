import { useState } from 'react'
import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
} from '@tanstack/react-table'
import { ArrowDown, ArrowUp, ArrowUpDown, Search, SearchX, SlidersHorizontal } from 'lucide-react'
import EmptyState from '@/components/EmptyState'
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
import { cn } from '@/lib/utils'

const ALL = '__all__'

// A filter matches when the cell equals the chosen option, or contains it for
// array values (e.g. advisingReasons).
function matchesOption(row, columnId, filterValue) {
  const value = row.getValue(columnId)
  return Array.isArray(value) ? value.includes(filterValue) : String(value) === filterValue
}

// Search looks at every column's value as text.
function matchesSearch(row, columnId, search) {
  const value = row.getValue(columnId)
  const text = Array.isArray(value) ? value.join(' ') : String(value ?? '')
  return text.toLowerCase().includes(String(search).toLowerCase())
}

// The list-page table: search, filters, sorting, pagination, row click, loading
// skeleton and empty states. Everything happens in the browser on `data`.
//
//   const columns = [
//     { accessorKey: 'studentId', header: 'Student ID', cell: ({ getValue }) => <span className="font-mono">{getValue()}</span> },
//     { accessorKey: 'fullName', header: 'Name' },
//     { accessorKey: 'status', header: 'Status', cell: ({ getValue }) => <StatusBadge status={getValue()} /> },
//     { id: 'advisor', accessorFn: (s) => s.assignedAdvisor?.fullName ?? '', header: 'Advisor' },
//   ]
//
//   <DataTable
//     columns={columns}
//     data={students}
//     loading={loading}
//     searchPlaceholder="Search by ID, name or email"
//     filters={[{ column: 'status', label: 'Status', options: [{ value: 'draft', label: 'Draft' }] }]}
//     onRowClick={(student) => navigate(`/students/${student._id}`)}
//     emptyState={{ title: 'No students yet', description: 'Run npm run seed to add some.' }}
//   />
//
// Set `enableSorting: false` on a column to stop it sorting (e.g. an actions column).
// `hiddenColumns={['studentId']}` hides columns that the search box and filters still use.
// A filter with `more: true` sits behind a "More filters" button instead of the toolbar.
// `selectedRowId` highlights the row whose `_id` matches (e.g. the one whose details are open).
// `searchable={false}` hides the search box, for pages that search on the server.
// `toolbar` can also be a function receiving { matchingRows, loading }.
// The rows follow the current filters and sort order, before pagination.
export default function DataTable({
  columns,
  data = [],
  loading = false,
  searchPlaceholder = 'Search',
  searchable = true,
  filters = [],
  onRowClick,
  emptyState = { title: 'Nothing here yet' },
  toolbar,
  pageSize = 10,
  initialSorting = [],
  hiddenColumns = [],
  selectedRowId,
}) {
  // Tables with a highlighted row give the first column a small left gap for its bar.
  const firstColumnGap = (index) => selectedRowId !== undefined && index === 0 && 'pl-3'
  const [sorting, setSorting] = useState(initialSorting)
  const [globalFilter, setGlobalFilter] = useState('')
  const [columnFilters, setColumnFilters] = useState([])
  const [pagination, setPagination] = useState({ pageIndex: 0, pageSize })
  const [columnVisibility] = useState(() =>
    Object.fromEntries(hiddenColumns.map((id) => [id, false])),
  )
  const [showMoreFilters, setShowMoreFilters] = useState(false)

  // TanStack Table returns non-memoizable functions; the React Compiler lint knows.
  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data,
    columns,
    state: { sorting, globalFilter, columnFilters, pagination, columnVisibility },
    onSortingChange: setSorting,
    onGlobalFilterChange: setGlobalFilter,
    onColumnFiltersChange: setColumnFilters,
    onPaginationChange: setPagination,
    defaultColumn: { filterFn: matchesOption },
    globalFilterFn: matchesSearch,
    getColumnCanGlobalFilter: () => true,
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    autoResetPageIndex: true,
  })

  const rows = table.getRowModel().rows
  const filteredCount = table.getFilteredRowModel().rows.length
  const isFiltered = Boolean(globalFilter) || columnFilters.length > 0
  const { pageIndex } = table.getState().pagination
  const firstShown = filteredCount ? pageIndex * pageSize + 1 : 0
  const lastShown = Math.min((pageIndex + 1) * pageSize, filteredCount)
  const toolbarContent =
    typeof toolbar === 'function'
      ? toolbar({
          matchingRows: table.getPrePaginationRowModel().rows.map((row) => row.original),
          loading,
        })
      : toolbar

  const clearFilters = () => {
    setGlobalFilter('')
    setColumnFilters([])
  }

  const mainFilters = filters.filter((filter) => !filter.more)
  const moreFilters = filters.filter((filter) => filter.more)
  const activeMoreFilters = moreFilters.filter(
    (filter) => table.getColumn(filter.column)?.getFilterValue() !== undefined,
  ).length
  const renderFilter = (filter) => (
    <Select
      key={filter.column}
      value={table.getColumn(filter.column)?.getFilterValue() ?? ALL}
      onValueChange={(value) =>
        table.getColumn(filter.column)?.setFilterValue(value === ALL ? undefined : value)
      }
    >
      <SelectTrigger className="h-9 w-auto min-w-40 bg-card" aria-label={filter.label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ALL}>All {filter.label.toLowerCase()}</SelectItem>
        {filter.options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2.5">
        {searchable && (
          <div className="relative w-full sm:w-72">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              value={globalFilter}
              onChange={(event) => setGlobalFilter(event.target.value)}
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder}
              className="pl-9"
            />
          </div>
        )}
        {mainFilters.map(renderFilter)}
        {moreFilters.length > 0 && (
          <Button
            variant="outline"
            onClick={() => setShowMoreFilters((shown) => !shown)}
            aria-expanded={showMoreFilters}
          >
            <SlidersHorizontal aria-hidden="true" />
            {showMoreFilters ? 'Fewer filters' : 'More filters'}
            {activeMoreFilters > 0 && ` (${activeMoreFilters})`}
          </Button>
        )}
        {isFiltered && (
          <Button variant="ghost" onClick={clearFilters}>
            Clear filters
          </Button>
        )}
        {toolbarContent && <div className="ml-auto flex gap-2.5">{toolbarContent}</div>}
        {showMoreFilters && moreFilters.length > 0 && (
          <div className="flex basis-full flex-wrap items-center gap-2.5">
            {moreFilters.map(renderFilter)}
          </div>
        )}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-t border-foreground text-sm">
          <thead>
            {table.getHeaderGroups().map((headerGroup) => (
              <tr key={headerGroup.id} className="border-b">
                {headerGroup.headers.map((header, index) => (
                  <th
                    key={header.id}
                    scope="col"
                    className={cn(
                      'py-2.5 pr-4 text-left text-xs font-normal whitespace-nowrap text-muted-foreground',
                      firstColumnGap(index),
                    )}
                    aria-sort={
                      { asc: 'ascending', desc: 'descending' }[header.column.getIsSorted()] ??
                      'none'
                    }
                  >
                    {header.isPlaceholder ? null : header.column.getCanSort() ? (
                      <button
                        type="button"
                        onClick={header.column.getToggleSortingHandler()}
                        className="inline-flex items-center gap-1 hover:text-foreground"
                      >
                        {flexRender(header.column.columnDef.header, header.getContext())}
                        <SortIcon direction={header.column.getIsSorted()} />
                      </button>
                    ) : (
                      flexRender(header.column.columnDef.header, header.getContext())
                    )}
                  </th>
                ))}
              </tr>
            ))}
          </thead>
          <tbody>
            {loading
              ? Array.from({ length: 5 }, (_, index) => (
                  <tr key={index} className="border-b">
                    {table.getVisibleLeafColumns().map((_, cell) => (
                      <td key={cell} className={cn('py-3.5 pr-4', firstColumnGap(cell))}>
                        <Skeleton className="h-4 w-full max-w-40" />
                      </td>
                    ))}
                  </tr>
                ))
              : rows.map((row) => {
                  const selected = selectedRowId != null && row.original._id === selectedRowId
                  return (
                    <tr
                      key={row.id}
                      aria-selected={selectedRowId != null ? selected : undefined}
                      className={cn(
                        'border-b transition-colors',
                        onRowClick &&
                          'cursor-pointer hover:bg-card focus-visible:bg-card focus-visible:outline-none',
                        selected && 'bg-card shadow-[inset_3px_0_0_var(--color-primary)]',
                      )}
                      onClick={onRowClick && (() => onRowClick(row.original))}
                      onKeyDown={
                        onRowClick &&
                        ((event) => {
                          if (event.key === 'Enter') onRowClick(row.original)
                        })
                      }
                      tabIndex={onRowClick ? 0 : undefined}
                    >
                      {row.getVisibleCells().map((cell, index) => (
                        <td
                          key={cell.id}
                          className={cn('py-3 pr-4 align-middle', firstColumnGap(index))}
                        >
                          {flexRender(cell.column.columnDef.cell, cell.getContext())}
                        </td>
                      ))}
                    </tr>
                  )
                })}
          </tbody>
        </table>

        {!loading && rows.length === 0 && (
          <div className="border-b">
            {isFiltered ? (
              <EmptyState
                icon={SearchX}
                title="No matches"
                description="Nothing matches your search and filters."
                action={
                  <Button variant="outline" onClick={clearFilters}>
                    Clear filters
                  </Button>
                }
              />
            ) : (
              <EmptyState {...emptyState} />
            )}
          </div>
        )}
      </div>

      {!loading && filteredCount > pageSize && (
        <div className="flex items-center justify-between gap-4 text-sm text-muted-foreground">
          <span>
            Showing {firstShown}–{lastShown} of {filteredCount}
          </span>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => table.previousPage()}
              disabled={!table.getCanPreviousPage()}
            >
              Previous
            </Button>
            <Button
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
    </div>
  )
}

function SortIcon({ direction }) {
  const Icon = direction === 'asc' ? ArrowUp : direction === 'desc' ? ArrowDown : ArrowUpDown
  return <Icon className={cn('size-3', !direction && 'opacity-40')} aria-hidden="true" />
}
