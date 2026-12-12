import {
  GRADE_SCALE,
  RECOVERY_PLAN_PROGRESS,
  RECOVERY_PLAN_STATUS,
  SEASON_LABELS,
  SEASONS,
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
// The season a study-plan semester is taught in: odd in winter, even in spring (the
// server's taughtInSeason). Null for no fixed semester (electives).
export const seasonOfSemester = (semester) =>
  Number.isInteger(semester) ? (semester % 2 === 1 ? SEASONS.WINTER : SEASONS.SPRING) : null
// Why a course can't be planned for a term's season, or null when it can.
export const notTaughtReason = (course, season) => {
  if (season !== SEASONS.WINTER && season !== SEASONS.SPRING) return null
  const taught = seasonOfSemester(course.semester)
  return taught && taught !== season ? `Only taught in ${SEASON_LABELS[taught]}` : null
}

// The plan's name when it has one, otherwise its reference (RP-0006).
export const planTitle = (plan) => plan?.name || plan?.reference || 'plan'
export const termLabel = (term) =>
  term ? `${SEASON_LABELS[term.season] ?? term.season} ${term.academicYear}` : '—'

// Orders terms within an academic year: Winter comes before Spring.
const SEASON_ORDER = { [SEASONS.WINTER]: 0, [SEASONS.SPRING]: 1 }
const termOrder = (term) => `${term?.academicYear ?? ''}:${SEASON_ORDER[term?.season] ?? 2}`
// The student's open plans (at most one per semester), earliest semester first.
export const openPlans = (plans) =>
  plans
    .filter((plan) => OPEN_STATUSES.includes(plan.status))
    .sort((a, b) => termOrder(a.term).localeCompare(termOrder(b.term)))
// The plan to show first: the earliest open one, otherwise the newest.
export const currentPlan = (plans) => openPlans(plans)[0] ?? plans[0] ?? null
// The chosen open plan when there is one, otherwise currentPlan.
export const shownPlan = (plans, chosenId) =>
  openPlans(plans).find((plan) => plan._id === chosenId) ?? currentPlan(plans)

// "78% → B (2.0)", using the server's mid-term scale (options.midtermScale).
export const percentLabel = (percentage, scale) => {
  const step = scale?.find((entry) => percentage >= entry.min)
  return step ? `${percentage}% → ${step.letter} (${step.grade.toFixed(1)})` : `${percentage}%`
}

// Read-only mid-term cell: the percentage (once stored) and its GUC grade.
// GUC grades: a bigger number is worse. A course is behind when its mid-term grade is
// worse than its target.
export const isBehind = (entry) =>
  entry.midtermGrade != null && entry.midtermGrade > entry.targetGrade
// Why the plan is off track, in one sentence, or null when it isn't.
export const offTrackReason = (plan) => {
  if (plan.progress !== RECOVERY_PLAN_PROGRESS.OFF_TRACK) return null
  const behind = plan.courses.filter(isBehind).map((entry) => entry.course?.code)
  return `Projected GPA ${formatGpa(plan.projectedGpa)} is worse than the target ${formatGpa(
    plan.targetGpa,
  )}.${behind.length ? ` Behind in ${behind.join(', ')}.` : ''}`
}
export const midtermLabel = (entry) =>
  entry.midtermGrade == null
    ? 'Not entered'
    : entry.midtermPercentage != null
      ? `${entry.midtermPercentage}% → ${gradeLabel(entry.midtermGrade)}`
      : gradeLabel(entry.midtermGrade)
