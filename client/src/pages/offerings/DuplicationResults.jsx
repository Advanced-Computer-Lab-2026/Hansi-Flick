import { Link } from 'react-router'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { getErrorMessage } from '@/lib/api'
import DataTable from '@/components/DataTable'
import StatusBadge from '@/components/StatusBadge'
import OfferingConflicts from './OfferingConflicts'
import { termLabel } from './offering-helpers'

const columns = [
  { accessorKey: 'courseLabel', header: 'Course' },
  {
    accessorKey: 'outcome',
    header: 'Result',
    cell: ({ getValue }) => (
      <StatusBadge
        label={getValue()}
        tone={getValue() === 'Copied as draft' ? 'success' : 'neutral'}
      />
    ),
  },
  { accessorKey: 'reason', header: 'Details' },
  {
    id: 'review',
    header: 'Review',
    cell: ({ row }) => (
      <Link className="text-primary underline" to={`/course-offerings/${row.original.offeringId}`}>
        Review offering
      </Link>
    ),
  },
]

export default function DuplicationResults({ result, terms, courses, onRefresh }) {
  const [refreshing, setRefreshing] = useState(false)
  const target = terms.find((term) => term._id === result.targetTerm)
  const from = terms.find((term) => term._id === result.sourceTerm)
  const rows = [
    ...result.copied.map((item) => ({
      ...item,
      outcome: 'Copied as draft',
      reason: 'Review and publish before scheduling',
    })),
    ...result.skipped.map((item) => ({ ...item, outcome: 'Skipped' })),
  ].map((item) => {
    const course = courses.find((course) => course._id === item.course)
    return {
      ...item,
      courseLabel: course ? `${course.code} — ${course.name}` : String(item.course),
    }
  })
  return (
    <section
      className="flex flex-col gap-4 rounded-lg border bg-card p-4"
      aria-label="Duplication results"
      aria-live="polite"
    >
      <h2 className="font-display text-xl">Duplication results</h2>
      <Button
        className="self-start"
        variant="outline"
        disabled={refreshing}
        onClick={async () => {
          setRefreshing(true)
          try {
            await onRefresh()
            toast.success('Offering conflicts refreshed')
          } catch (error) {
            toast.error(getErrorMessage(error))
          } finally {
            setRefreshing(false)
          }
        }}
      >
        {refreshing ? 'Refreshing…' : 'Refresh conflicts'}
      </Button>
      <p className="text-sm text-muted-foreground">
        After editing an offering, refresh conflicts to check your changes. This does not duplicate
        offerings again.
      </p>
      <p className="text-sm text-muted-foreground">
        {from && termLabel(from)} → {target && termLabel(target)}. {result.copied.length} copied,{' '}
        {result.skipped.length} skipped, {result.conflicts.length} conflicts flagged.
      </p>
      <DataTable
        columns={columns}
        data={rows}
        searchPlaceholder="Search duplication results"
        emptyState={{
          title: 'No source offerings',
          description: 'The source term contains no offerings to copy.',
        }}
      />
      <OfferingConflicts conflicts={result.conflicts} />
    </section>
  )
}
