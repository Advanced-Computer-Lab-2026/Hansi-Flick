import { useState } from 'react'
import DataTable from '@/components/DataTable'
import StatCard, { StatGroup } from '@/components/StatCard'
import StatusBadge from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { RECOVERY_PLAN_PROGRESS_LABELS, RECOVERY_PLAN_STATUS_LABELS } from '@/constants'
import { formatDate } from '@/pages/mandatory-removal/removal-format'
import {
  PROGRESS_STAT_TONES,
  PROGRESS_TONES,
  STATUS_TONES,
  formatGpa,
  gradeLabel,
  isBehind,
  midtermLabel,
  offTrackReason,
  termLabel,
} from './recovery-plan-format'

// Owner: Mohy (MS3 Recovery). Read-only pieces of a recovery plan, shared by the
// Advisor's workspace tab and the student's Academic record tab.

// Switches between a student's open plans when there is more than one (one per
// semester, e.g. Winter and Spring). Shows nothing for a single plan.
export function PlanPicker({ plans, value, onChange }) {
  if (plans.length < 2) return null
  return (
    <Tabs value={value} onValueChange={onChange}>
      <TabsList>
        {plans.map((plan) => (
          <TabsTrigger key={plan._id} value={plan._id}>
            {termLabel(plan.term)}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  )
}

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
          {plan.name || (
            <>
              Recovery plan <span className="font-mono">{plan.reference}</span>
            </>
          )}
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
          {offTrackReason(plan) && (
            <p className="rounded-lg bg-warning p-3 text-sm text-warning-foreground">
              {offTrackReason(plan)}
            </p>
          )}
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
        <StatCard label="Credit hours" value={plan.maxCreditHours} suffix="hours" />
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

// The course code, with a Retake badge for a failed course taken again.
const codeCell = ({ row }) => (
  <span className="flex flex-wrap items-center gap-2">
    <span className="font-mono">{row.original.course?.code}</span>
    {row.original.isRetake && <StatusBadge label="Retake" tone="warning" />}
  </span>
)

// `midtermCell` (optional) replaces the mid-term column, for grade entry.
export function PlanCourses({ plan, midtermCell }) {
  const columns = [
    { accessorKey: 'course.code', header: 'Course code', cell: codeCell },
    { accessorKey: 'course.name', header: 'Course name' },
    { accessorKey: 'course.creditHours', header: 'Credit hours' },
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
    {
      // Mid-term grade compared with the target: which course pulls the plan off track.
      id: 'onTarget',
      header: 'Compared with target',
      enableSorting: false,
      cell: ({ row }) =>
        row.original.midtermGrade == null ? (
          <span className="text-muted-foreground">—</span>
        ) : isBehind(row.original) ? (
          <StatusBadge label="Behind target" tone="warning" />
        ) : (
          <StatusBadge label="On target" tone="success" />
        ),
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

// Folded away by default: every status change, and anything passed as children (the
// Advisor's earlier plans).
export function PlanHistory({ plan, children, title = 'History' }) {
  const [open, setOpen] = useState(false)
  return (
    <PlanCard
      label={title}
      title={title}
      description={open ? 'Every status change of this plan.' : undefined}
      actions={
        <Button variant="outline" size="sm" onClick={() => setOpen((value) => !value)}>
          {open ? 'Hide' : 'Show'}
        </Button>
      }
    >
      {open && (
        <div className="space-y-4">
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
          {children}
        </div>
      )}
    </PlanCard>
  )
}
