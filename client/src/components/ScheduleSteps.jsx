import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { stepPath } from '@/lib/schedule-steps'
import { cn } from '@/lib/utils'

// The four steps of building an advising student's schedule, shown at the top of the
// schedule builder and slot assignment pages so it's clear where you are and what's next.
//   <ScheduleSteps studentId={id} termId={termId} current="mandatory" />
// current: mandatory | other | groups | review. termId (optional) keeps the chosen
// semester on every step. Steps 1, 2 and 4 are cards of the schedule builder (?step=),
// step 3 is the slot assignment page.
const STEPS = [
  { key: 'mandatory', label: 'Mandatory courses' },
  { key: 'other', label: 'Other courses' },
  { key: 'groups', label: 'Groups & times' },
  { key: 'review', label: 'Student review' },
]

export default function ScheduleSteps({ studentId, current, termId }) {
  return (
    <nav aria-label="Schedule steps">
      <ol className="flex flex-wrap items-center gap-2 text-sm">
        {STEPS.map((step, index) => {
          const active = step.key === current
          return (
            <li key={step.key} className="flex items-center gap-2">
              {index > 0 && <span aria-hidden="true" className="h-px w-6 bg-border" />}
              <Link
                to={stepPath(studentId, step.key, termId)}
                aria-current={active ? 'step' : undefined}
                className={cn(
                  'flex items-center gap-2 rounded-full border px-3 py-1 transition-colors',
                  active
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <span className="font-mono">{index + 1}</span>
                {step.label}
              </Link>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

// The same footer on every step: Back on the left, the next step on the right.
// back/next: { label, to } for a link, or { label, onClick, disabled, note } for a button.
export function StepFooter({ back, next, children }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 border-t pt-4">
      <div className="flex flex-col gap-1">
        {back && <StepButton {...back} variant="outline" />}
      </div>
      <div className="flex flex-wrap items-start justify-end gap-2">
        {children}
        {next && <StepButton {...next} />}
      </div>
    </div>
  )
}

function StepButton({ label, to, onClick, disabled, note, variant }) {
  return (
    <div className="flex flex-col gap-1">
      {to && !disabled ? (
        <Button variant={variant} asChild>
          <Link to={to}>{label}</Link>
        </Button>
      ) : (
        <Button variant={variant} onClick={onClick} disabled={disabled}>
          {label}
        </Button>
      )}
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
    </div>
  )
}
