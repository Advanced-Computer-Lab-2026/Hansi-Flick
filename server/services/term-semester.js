import { SEASONS } from '../constants/index.js'
import { Term } from '../models/index.js'

// Owner: Layal. The semester an advising student will be in during `term`, for
// building a future term's schedule: their current semester plus one for each Winter
// or Spring term after the current one (Summer doesn't move them on). The current
// term and earlier ones keep the current semester. Capped at semester 10.
export const LAST_SEMESTER = 10

export function semestersAhead(currentSemester, ahead) {
  if (!Number.isInteger(currentSemester)) return currentSemester
  if (currentSemester >= LAST_SEMESTER) return currentSemester
  return Math.min(currentSemester + Math.max(0, ahead), LAST_SEMESTER)
}

export async function semesterInTerm(currentSemester, term, session = null) {
  const current = await Term.findCurrent()
  if (!current || !term?.termStart || term.termStart <= current.termStart) return currentSemester
  const ahead = await Term.countDocuments({
    termStart: { $gt: current.termStart, $lte: term.termStart },
    season: { $in: [SEASONS.WINTER, SEASONS.SPRING] },
  }).session(session)
  return semestersAhead(currentSemester, ahead)
}
