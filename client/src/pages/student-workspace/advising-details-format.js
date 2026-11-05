// Owner: Mohy (req 59). Wording for the Advising details tab. The rules are on the
// server (server/services/advising-details.service.js); this only formats its results.

export const BACHELOR_ELIGIBILITY = Object.freeze({
  ELIGIBLE: 'eligible',
  NOT_ELIGIBLE: 'notEligible',
  CANNOT_BE_DETERMINED: 'cannotBeDetermined',
})

const ELIGIBILITY_BADGES = Object.freeze({
  [BACHELOR_ELIGIBILITY.ELIGIBLE]: { label: 'Eligible', tone: 'success' },
  [BACHELOR_ELIGIBILITY.NOT_ELIGIBLE]: { label: 'Not eligible', tone: 'danger' },
  [BACHELOR_ELIGIBILITY.CANNOT_BE_DETERMINED]: { label: 'Cannot be determined', tone: 'neutral' },
})

const counted = (count, singular, plural) => `${count} ${count === 1 ? singular : plural}`
const failedCourses = (count) =>
  counted(count, 'unresolved failed course', 'unresolved failed courses')

export function eligibilityBadge(status) {
  return ELIGIBILITY_BADGES[status] ?? { label: status ?? '—', tone: 'neutral' }
}

// "Not eligible: 14 semester 1–6 courses not completed, RPW 401 not passed"
export function summarizeEligibility(eligibility) {
  if (!eligibility) return '—'
  const {
    status,
    failedCount,
    maxFailedCourses,
    englishNotPassed = [],
    incompleteCourses = [],
  } = eligibility

  if (status === BACHELOR_ELIGIBILITY.CANNOT_BE_DETERMINED) {
    return 'Cannot be determined: no declared CSEN or DMET major'
  }
  if (status === BACHELOR_ELIGIBILITY.ELIGIBLE) {
    return failedCount > 0 ? `Eligible: ${failedCourses(failedCount)} (allowed)` : 'Eligible'
  }
  if (status !== BACHELOR_ELIGIBILITY.NOT_ELIGIBLE) return status ?? '—'

  const parts = []
  if (incompleteCourses.length) {
    parts.push(
      `${counted(incompleteCourses.length, 'semester 1–6 course', 'semester 1–6 courses')} not completed`,
    )
  }
  if (englishNotPassed.length) parts.push(`${englishNotPassed.join(', ')} not passed`)
  if (failedCount > maxFailedCourses) {
    parts.push(`${failedCourses(failedCount)} (at most ${maxFailedCourses} allowed)`)
  }
  return parts.length ? `Not eligible: ${parts.join(', ')}` : 'Not eligible'
}

// The headed lists for the expandable section. Empty lists are left out.
export function eligibilityCourseLists(eligibility) {
  return [
    { title: 'English not passed', courses: eligibility?.englishNotPassed },
    { title: 'Semester 1–6 not completed', courses: eligibility?.incompleteCourses },
    { title: 'Unresolved failed courses', courses: eligibility?.failedCourses },
  ].filter(({ courses }) => courses?.length)
}

export function describeAllowance(allowance) {
  if (allowance?.allowance == null) {
    return { value: allowance?.note ?? '—', detail: null }
  }
  const value = `${allowance.allowance} credit hours`
  if (allowance.reduced) {
    return {
      value,
      detail: `Reduced from ${allowance.standardAllowance} for probation. No increase allowed.`,
    }
  }
  return { value, detail: allowance.note ?? 'Standard allowance' }
}

export function probationBadge(probation) {
  if (probation === true) return { label: 'On probation', tone: 'danger' }
  if (probation === false) return { label: 'Not on probation', tone: 'success' }
  return { label: 'Unknown', tone: 'neutral' }
}
