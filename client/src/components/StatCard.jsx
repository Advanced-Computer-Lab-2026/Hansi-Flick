import { cn } from '@/lib/utils'

const TONE_CLASSES = {
  default: '',
  warning: 'text-warning-foreground',
  danger: 'text-danger-foreground',
  success: 'text-success-foreground',
}

// A row of figures in one ruled card (Student Workspace header, dashboards).
//   <StatGroup>
//     <StatCard label="Credit hours" value={24} suffix="/ 28" />
//     <StatCard label="GPA" value="2.84" />
//     <StatCard label="Blocking step" value="CSEN 601 lab missing" tone="warning" />
//   </StatGroup>
export function StatGroup({ children, className }) {
  return (
    <div
      className={cn(
        'grid grid-cols-2 divide-border rounded-xl border bg-card sm:auto-cols-fr sm:grid-flow-col sm:grid-cols-none sm:divide-x',
        className,
      )}
    >
      {children}
    </div>
  )
}

// Numbers use the display face; text values (like a blocking step) stay in the body face.
export default function StatCard({ label, value, suffix, tone = 'default', className }) {
  const isNumber = typeof value === 'number' || /^[\d.,\s/]+$/.test(String(value))
  return (
    <div className={cn('flex flex-col gap-1 px-4.5 py-3.5', className)}>
      <span className="text-xs text-muted-foreground">{label}</span>
      <span
        className={cn(
          isNumber ? 'font-display text-3xl font-semibold' : 'text-base leading-snug font-medium',
          TONE_CLASSES[tone],
        )}
      >
        {value}
        {suffix && (
          <span className="ml-1 font-display text-base font-normal text-muted-foreground">
            {suffix}
          </span>
        )}
      </span>
    </div>
  )
}
