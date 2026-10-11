import {
  ACADEMIC_STANDING,
  ACADEMIC_STANDING_LABELS,
  ACCOUNT_STATUS,
  ACCOUNT_STATUS_LABELS,
  ADVISING_WORKFLOW_STATUS,
  ADVISING_WORKFLOW_STATUS_LABELS,
  COURSE_RECORD_STATUS,
  COURSE_RECORD_STATUS_LABELS,
  NORMAL_WORKFLOW_STATUS,
  NORMAL_WORKFLOW_STATUS_LABELS,
  PUBLICATION_STATUS,
  PUBLICATION_STATUS_LABELS,
  SCHEDULE_STATUS,
  SCHEDULE_STATUS_LABELS,
} from '@/constants'
import { cn } from '@/lib/utils'

const TONE_CLASSES = {
  success: 'bg-success text-success-foreground',
  warning: 'bg-warning text-warning-foreground',
  danger: 'bg-danger text-danger-foreground',
  info: 'bg-course-4 text-course-4-foreground',
  neutral: 'bg-muted text-muted-foreground',
}

// One color per meaning: green = done/fine, amber = needs action, red = problem,
// slate = waiting on someone else, grey = inactive or not started.
const TONES = {
  [NORMAL_WORKFLOW_STATUS.SCHEDULE_ASSIGNED]: 'success',
  [NORMAL_WORKFLOW_STATUS.SWAP_REQUEST_OPEN]: 'warning',
  [NORMAL_WORKFLOW_STATUS.SWAP_COMPLETED]: 'success',
  [NORMAL_WORKFLOW_STATUS.SWAP_WITHDRAWN]: 'neutral',
  [NORMAL_WORKFLOW_STATUS.SWAP_EXPIRED]: 'neutral',

  [ADVISING_WORKFLOW_STATUS.NOT_STARTED]: 'neutral',
  [ADVISING_WORKFLOW_STATUS.DRAFT]: 'warning',
  [ADVISING_WORKFLOW_STATUS.READY_FOR_STUDENT_REVIEW]: 'info',
  [ADVISING_WORKFLOW_STATUS.CHANGE_REQUEST_PENDING]: 'warning',
  [ADVISING_WORKFLOW_STATUS.PENDING_APPROVAL]: 'warning',
  [ADVISING_WORKFLOW_STATUS.AWAITING_PAYMENT_CHOICE]: 'warning',
  [ADVISING_WORKFLOW_STATUS.DEFERRED_TO_NEXT_INSTALLMENT]: 'info',
  [ADVISING_WORKFLOW_STATUS.READY_TO_PROCESS]: 'success',
  [ADVISING_WORKFLOW_STATUS.PROCESSED]: 'success',
  [ADVISING_WORKFLOW_STATUS.REOPENED]: 'danger',

  [SCHEDULE_STATUS.DRAFT]: 'warning',
  [SCHEDULE_STATUS.READY_FOR_STUDENT_REVIEW]: 'info',
  [SCHEDULE_STATUS.PROCESSED]: 'success',

  [PUBLICATION_STATUS.DRAFT]: 'warning',
  [PUBLICATION_STATUS.PUBLISHED]: 'success',

  [ACCOUNT_STATUS.ACTIVE]: 'success',
  [ACCOUNT_STATUS.INACTIVE]: 'neutral',

  [ACADEMIC_STANDING.GOOD]: 'success',
  [ACADEMIC_STANDING.PROBATION]: 'danger',

  [COURSE_RECORD_STATUS.PASSED]: 'success',
  [COURSE_RECORD_STATUS.FAILED]: 'danger',
  [COURSE_RECORD_STATUS.CURRENT]: 'info',
  [COURSE_RECORD_STATUS.UNATTENDED]: 'danger',
}

const LABELS = {
  ...PUBLICATION_STATUS_LABELS,
  ...SCHEDULE_STATUS_LABELS,
  ...NORMAL_WORKFLOW_STATUS_LABELS,
  ...ADVISING_WORKFLOW_STATUS_LABELS,
  ...ACCOUNT_STATUS_LABELS,
  ...ACADEMIC_STANDING_LABELS,
  ...COURSE_RECORD_STATUS_LABELS,
}

// A pill for any status value from the constants: label and color are looked up.
//   <StatusBadge status={ADVISING_WORKFLOW_STATUS.READY_FOR_STUDENT_REVIEW} />
// For anything else, pass your own label and tone:
//   <StatusBadge label="Lab missing" tone="warning" />
export default function StatusBadge({ status, label, tone, className }) {
  const resolvedTone = tone ?? TONES[status] ?? 'neutral'
  return (
    <span
      className={cn(
        'inline-flex w-fit shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap',
        TONE_CLASSES[resolvedTone],
        className,
      )}
    >
      {label ?? LABELS[status] ?? status}
    </span>
  )
}
