export function optionalIds(entries) {
  return entries.filter((entry) => !entry.isMandatory).map((entry) => String(entry.offering))
}

export function sameSelection(a, b) {
  return JSON.stringify([...a].sort()) === JSON.stringify([...b].sort())
}

export function displayedCredits(entries, allowed, extra) {
  const valid = entries.every((entry) => Number.isFinite(entry.course?.creditHours))
  const selected = valid ? entries.reduce((sum, entry) => sum + entry.course.creditHours, 0) : null
  return {
    selected,
    allowed,
    extra,
    remaining:
      allowed == null || selected == null || extra == null ? null : allowed + extra - selected,
  }
}
