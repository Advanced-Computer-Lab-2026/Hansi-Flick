import {
  GRADE_SCALE,
  RECOVERY_PLAN_PROGRESS,
  RECOVERY_PLAN_STATUS,
  SEASON_LABELS,
} from '@/constants'

// Owner: Mohy (MS3 Recovery). Formatting and choices shared by the recovery-plan tabs.

export const STATUS_TONES = {
  [RECOVERY_PLAN_STATUS.DRAFT]: 'warning',
  [RECOVERY_PLAN_STATUS.ACTIVE]: 'info',
  [RECOVERY_PLAN_STATUS.COMPLETED]: 'success',
  [RECOVERY_PLAN_STATUS.CANCELLED]: 'neutral',
}
export const PROGRESS_TONES = {
  [RECOVERY_PLAN_PROGRESS.NOT_STARTED]: 'neutral',
  [RECOVERY_PLAN_PROGRESS.ON_TRACK]: 'success',
  [RECOVERY_PLAN_PROGRESS.OFF_TRACK]: 'danger',
}
export const PROGRESS_STAT_TONES = {
  [RECOVERY_PLAN_PROGRESS.ON_TRACK]: 'success',
  [RECOVERY_PLAN_PROGRESS.OFF_TRACK]: 'danger',
}

export const OPEN_STATUSES = [RECOVERY_PLAN_STATUS.DRAFT, RECOVERY_PLAN_STATUS.ACTIVE]

export const formatGpa = (value) => (value == null ? '—' : Number(value).toFixed(2))
export const gradeLabel = (value) => {
  if (value == null) return '—'
  const entry = GRADE_SCALE.find((grade) => Math.abs(grade.value - value) < 1e-9)
  return entry ? `${entry.letter} (${entry.value.toFixed(1)})` : Number(value).toFixed(1)
}
export const termLabel = (term) =>
  term ? `${SEASON_LABELS[term.season] ?? term.season} ${term.academicYear}` : '—'

// The plan to show first: the open one, otherwise the newest.
export const currentPlan = (plans) =>
  plans.find((plan) => OPEN_STATUSES.includes(plan.status)) ?? plans[0] ?? null

// "78% → B (2.0)", using the server's mid-term scale (options.midtermScale).
export const percentLabel = (percentage, scale) => {
  const step = scale?.find((entry) => percentage >= entry.min)
  return step ? `${percentage}% → ${step.letter} (${step.grade.toFixed(1)})` : `${percentage}%`
}

// Read-only mid-term cell: the percentage (once stored) and its GUC grade.
export const midtermLabel = (entry) =>
  entry.midtermGrade == null
    ? 'Not entered'
    : entry.midtermPercentage != null
      ? `${entry.midtermPercentage}% → ${gradeLabel(entry.midtermGrade)}`
      : gradeLabel(entry.midtermGrade)
