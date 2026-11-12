import { Link } from 'react-router'
import DataTable from '@/components/DataTable'
import { DAY_LABELS, SLOT_TYPE_LABELS, formatTimeRange } from '@/constants'
import { termLabel } from './offering-helpers'

const columns = [
  { accessorKey: 'message', header: 'Conflict' },
  {
    id: 'time',
    accessorFn: (item) =>
      `${DAY_LABELS[item.day]} ${formatTimeRange(item.startTime, item.endTime)}`,
    header: 'Meeting',
    cell: ({ getValue }) => <span className="font-mono">{getValue()}</span>,
  },
  {
    id: 'groups',
    accessorFn: (item) =>
      (item.groups ?? [])
        .map(
          (group) =>
            `${group.courseCode} ${group.courseName} ${SLOT_TYPE_LABELS[group.slotType]} ${group.groupNumber}`,
        )
        .join(' '),
    header: 'Conflicting groups',
    cell: ({ row }) => (
      <div className="flex flex-col gap-2">
        {(row.original.groups ?? []).map((group) => (
          <div key={group.groupId} className="flex flex-col gap-1">
            <Link className="text-primary underline" to={`/course-offerings/${group.offeringId}`}>
              <span className="font-mono">{group.courseCode}</span> ·{' '}
              {SLOT_TYPE_LABELS[group.slotType]} {group.groupNumber}
            </Link>
            <span className="text-xs text-muted-foreground">
              {group.courseName}
              {group.term ? ` · ${termLabel(group.term)}` : ''}
            </span>
            <span className="font-mono text-xs">
              Room {group.meeting.room} · {group.meeting.frequency}
              {group.meeting.weeks ? ` (${group.meeting.weeks} weeks)` : ''}
            </span>
          </div>
        ))}
      </div>
    ),
  },
]

export default function OfferingConflicts({ conflicts = [] }) {
  if (!conflicts.length) return null
  return (
    <section className="flex flex-col gap-3" aria-label="Offering conflicts">
      <h2 className="font-display text-xl">Conflicts to review</h2>
      <p className="text-sm text-muted-foreground">
        Conflicts with other drafts are warnings. You can publish the first offering; conflicts with
        published offerings or within this offering must be resolved before publishing. Instructors
        are assigned to whole offerings, so shared names indicate potential instructor conflicts
        between their meetings.
      </p>
      <DataTable columns={columns} data={conflicts} searchPlaceholder="Search conflicts" />
    </section>
  )
}
