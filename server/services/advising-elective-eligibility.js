export function advisingElectiveIssue(major, semester, eligibleGroups) {
  if (!(semester >= 9)) return 'SEMESTER_AHEAD'
  if (!eligibleGroups?.some((group) => group.major === major && group.semester <= semester)) {
    return 'NO_ELIGIBLE_GROUP'
  }
  return null
}
