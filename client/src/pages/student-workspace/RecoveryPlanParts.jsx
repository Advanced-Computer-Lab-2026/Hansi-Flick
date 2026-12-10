import DataTable from '@/components/DataTable'
import StatCard, { StatGroup } from '@/components/StatCard'
import StatusBadge from '@/components/StatusBadge'
import { RECOVERY_PLAN_PROGRESS_LABELS, RECOVERY_PLAN_STATUS_LABELS } from '@/constants'
import { formatDate, formatDateTime } from '@/pages/mandatory-removal/removal-format'
import {
  PROGRESS_STAT_TONES,
  PROGRESS_TONES,
  STATUS_TONES,
  formatGpa,
  gradeLabel,
  midtermLabel,
  termLabel,
} from './recovery-plan-format'

// Owner: Mohy (MS3 Recovery). Read-only pieces of a recovery plan, shared by the
// Advisor's workspace tab and the student's Academic record tab.

export function PlanStatusBadge({ status }) {
  return (
    <StatusBadge
      label={RECOVERY_PLAN_STATUS_LABELS[status] ?? status}
      tone={STATUS_TONES[status]}
    />
  )
}

export function ProgressBadge({ progress }) {
  return (
    <StatusBadge
      label={RECOVERY_PLAN_PROGRESS_LABELS[progress] ?? progress}
      tone={PROGRESS_TONES[progress]}
    />
  )
}

// One card of the tab, laid out like the Draft schedule tab: title and description on
// the left, actions on the right with the reasons they're unavailable underneath.
export function PlanCard({ title, description, actions, reasons = [], children, label }) {
  return (
    <section aria-label={label} className="space-y-5 rounded-xl border bg-card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <h2 className="font-display text-lg">{title}</h2>
          {description && (
            <div className="text-sm break-words text-muted-foreground">{description}</div>
          )}
        </div>
        {(actions || reasons.length > 0) && (
          <div className="flex max-w-full flex-col items-end gap-2">
            {actions && <div className="flex flex-wrap justify-end gap-2">{actions}</div>}
            {reasons.map((reason) => (
              <p key={reason} className="max-w-xs text-right text-sm text-muted-foreground">
                {reason}
              </p>
            ))}
          </div>
        )}
      </div>
      {children}
    </section>
  )
}

export function PlanSummary({ plan, actions, reasons, notice }) {
  return (
    <PlanCard
      label="Recovery plan"
      title={
        <>
          Recovery plan <span className="font-mono">{plan.reference}</span>
        </>
      }
      description={
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <PlanStatusBadge status={plan.status} />
            <ProgressBadge progress={plan.progress} />
            <span>
              {termLabel(plan.term)} · Created by {plan.advisor?.fullName ?? '—'}
            </span>
          </div>
          {notice && <p>{notice}</p>}
        </div>
      }
      actions={actions}
      reasons={reasons}
    >
      <StatGroup>
        <StatCard label="Target GPA" value={formatGpa(plan.targetGpa)} />
        <StatCard
          label="Projected GPA"
          value={formatGpa(plan.projectedGpa)}
          tone={PROGRESS_STAT_TONES[plan.progress]}
        />
        <StatCard label="Hour limit" value={plan.maxCreditHours} suffix="hours" />
        <StatCard
          label="Last checked"
          value={plan.lastCheckedAt ? formatDateTime(plan.lastCheckedAt) : 'Not yet'}
        />
      </StatGroup>
      {(plan.note || plan.cancelReason) && (
        <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
          {plan.note && (
            <div className="flex min-w-0 flex-col gap-1">
              <dt className="text-xs text-muted-foreground">Note</dt>
              <dd className="text-sm break-words">{plan.note}</dd>
            </div>
          )}
          {plan.cancelReason && (
            <div className="flex min-w-0 flex-col gap-1">
              <dt className="text-xs text-muted-foreground">Cancel reason</dt>
              <dd className="text-sm break-words">{plan.cancelReason}</dd>
            </div>
          )}
        </dl>
      )}
    </PlanCard>
  )
}

const codeCell = ({ getValue }) => <span className="font-mono">{getValue()}</span>

// `midtermCell` (optional) replaces the mid-term column, for grade entry.
export function PlanCourses({ plan, midtermCell }) {
  const columns = [
    { accessorKey: 'course.code', header: 'Course code', cell: codeCell },
    { accessorKey: 'course.name', header: 'Course name' },
    { accessorKey: 'course.creditHours', header: 'Credit hours' },
    {
      accessorKey: 'isRetake',
      header: 'Retake',
      cell: ({ getValue }) => (getValue() ? 'Yes' : 'No'),
    },
    {
      accessorKey: 'targetGrade',
      header: 'Target grade',
      cell: ({ getValue }) => gradeLabel(getValue()),
    },
    {
      accessorKey: 'midtermGrade',
      header: 'Mid-term mark',
      enableSorting: false,
      cell: midtermCell ?? (({ row }) => midtermLabel(row.original)),
    },
  ]
  return (
    <DataTable
      columns={columns}
      data={plan.courses}
      searchable={false}
      emptyState={{ title: 'No courses in this plan' }}
    />
  )
}

export function PlanHistory({ plan }) {
  return (
    <PlanCard label="History" title="History" description="Every status change of this plan.">
      <ol className="space-y-2 text-sm">
        {plan.history.map((entry, index) => (
          <li key={index} className="flex flex-wrap items-center gap-2">
            <PlanStatusBadge status={entry.status} />
            <span>{entry.by?.fullName ?? '—'}</span>
            <span className="text-muted-foreground">{formatDate(entry.at)}</span>
            {entry.note && (
              <span className="break-words text-muted-foreground">· {entry.note}</span>
            )}
          </li>
        ))}
      </ol>
    </PlanCard>
  )
}
