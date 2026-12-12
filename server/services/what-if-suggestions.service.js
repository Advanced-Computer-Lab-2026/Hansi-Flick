import { ADVISING_REASONS, COURSE_RECORD_STATUS, GRADE_SCALE, SEASONS } from '../constants/index.js'
import { AcademicRecord } from '../models/index.js'
import AppError from '../utils/app-error.js'
import {
  PROBATION_VIEW,
  accessBlockReason,
  applyChangesToRecords,
  buildWhatIfOptions,
  findStudent,
  inPlan,
  loadProjectionData,
  projectFromData,
  taughtInSeason,
} from './academic-projection.service.js'
import { BACHELOR_ELIGIBILITY } from './advising-details.service.js'

// Owner: Mohy (MS3 What-if, step 3). "Suggest the best plan": finds sets of courses and
// the worst passing grades that still reach a goal. Every check is a projectFromData
// call, so probation, allowance and eligibility rules stay in their own functions.
// Nothing is saved.

// ---- Assumptions (Mohy): one constant each ----

// S1: "out of advising" can't be reached through grades for these advising reasons.
export const GRADE_UNREACHABLE_ADVISING_REASONS = Object.freeze([
  ADVISING_REASONS.UNDECLARED_MAJOR,
  ADVISING_REASONS.TRANSFER,
])
// S3: search bounds. At most this many optional courses (retakes first, then current,
// then addable by difficulty) and combinations, tried smallest plans first.
export const MAX_OPTIONAL_CANDIDATES = 10
export const MAX_COMBINATIONS = 1024
export const MAX_SUGGESTIONS = 3
// S4: a course needs this many graded records (all students) for its own difficulty;
// below that it gets the neutral difficulty (mean of the known courses).
export const MIN_RECORDS_FOR_DIFFICULTY = 5
// S5: difficulty = average of fail rate and the average grade on a 0-1 scale; with no
// data at all it is this value.
export const FALLBACK_DIFFICULTY = 0.5
// S6: difficulty labels: below EASY is easy, from HARD up is hard, medium between.
export const DIFFICULTY_THRESHOLDS = Object.freeze({ EASY: 0.18, HARD: 0.35 })
// S7: the total is capped by the next-term allowance at the current GPA, counting every
// course in the plan (retakes, current and added). No allowance defined → no cap.
export const PLAN_HOURS_COUNT_ALL_COURSES = true
// S8: "max credit hours" is per course: candidates above it are left out.
export const MAX_CREDIT_HOURS_IS_PER_COURSE = true

export const GOALS = Object.freeze({
  OFF_PROBATION: 'offProbation',
  OUT_OF_ADVISING: 'outOfAdvising',
  BACHELOR_ELIGIBLE: 'bachelorEligible',
})

// S2: only "out of advising" forces courses into every plan: every failed course (as a
// retake) and every unattended course. The other goals may leave them out.
export const GOALS_REQUIRING_ALL_UNRESOLVED = Object.freeze([GOALS.OUT_OF_ADVISING])

export const CONSTRAINTS = Object.freeze({
  ALLOWANCE: 'allowance',
  MAX_CREDIT_HOURS: 'maxCreditHours',
  MAX_COURSES: 'maxCourses',
  GRADES: 'grades',
  ADVISING_REASON: 'advisingReason',
  MAJOR: 'major',
  NOT_IN_PLAN: 'notInPlan',
})

export const SUGGESTION_MESSAGES = Object.freeze({
  INVALID_GOAL: `Goal must be one of ${Object.values(GOALS).join(', ')}`,
  INVALID_PREFERENCES: 'Preferences must be an object',
  INVALID_FLAG: (field) => `${field} must be true or false`,
  INVALID_NUMBER: (field) => `${field} must be a whole number of at least 1`,
  BLOCKED: {
    [CONSTRAINTS.ALLOWANCE]: (n) => `Blocked by the next-term allowance (${n} credit hours)`,
    [CONSTRAINTS.MAX_CREDIT_HOURS]: (n) => `Blocked by the limit of ${n} credit hours per course`,
    [CONSTRAINTS.MAX_COURSES]: (n) => `Blocked by the maximum of ${n} courses`,
    [CONSTRAINTS.GRADES]: () => 'Not reachable even with A+ in every candidate course',
    [CONSTRAINTS.ADVISING_REASON]: () =>
      "Can't be reached through grades: the advising reason is an undeclared major or a transfer",
    [CONSTRAINTS.MAJOR]: () => 'Cannot be determined without a declared CSEN or DMET major',
    [CONSTRAINTS.NOT_IN_PLAN]: (codes) =>
      `Can't be reached through grades: ${codes} is unattended and not in the student's study plan`,
  },
})

export const DIFFICULTY_LEVELS = Object.freeze({ EASY: 'easy', MEDIUM: 'medium', HARD: 'hard' })

const { FAILED, PASSED, UNATTENDED } = COURSE_RECORD_STATUS
// Passing grades from best (0.7) to worst (4.0).
const PASSING = GRADE_SCALE.filter((entry) => entry.letter !== 'F').map((entry) => entry.value)
const WORST_GRADE = GRADE_SCALE.at(-1).value
const letterOf = (grade) => GRADE_SCALE.find((entry) => entry.value === grade)?.letter ?? '—'
const nearestLetter = (grade) =>
  GRADE_SCALE.reduce((best, entry) =>
    Math.abs(entry.value - grade) < Math.abs(best.value - grade) ? entry : best,
  ).letter
const idOf = (value) => String(value?._id ?? value)
const KIND_ORDER = Object.freeze({ retake: 0, current: 1, add: 2 })

// ---- Pure functions (unit-tested without a database) ----

const positiveInt = (value, field) => {
  if (value === undefined || value === null || value === '') return null
  if (!Number.isInteger(value) || value < 1) {
    throw new AppError(400, SUGGESTION_MESSAGES.INVALID_NUMBER(field))
  }
  return value
}
const flag = (value, field) => {
  if (value === undefined || value === null) return false
  if (typeof value !== 'boolean') throw new AppError(400, SUGGESTION_MESSAGES.INVALID_FLAG(field))
  return value
}

export function parseSuggestionRequest(body) {
  const source = body ?? {}
  if (!Object.values(GOALS).includes(source.goal)) {
    throw new AppError(400, SUGGESTION_MESSAGES.INVALID_GOAL)
  }
  const prefs = source.preferences ?? {}
  if (typeof prefs !== 'object' || Array.isArray(prefs)) {
    throw new AppError(400, SUGGESTION_MESSAGES.INVALID_PREFERENCES)
  }
  // Optional: only courses taught in this season (a recovery plan's term).
  if (source.season !== undefined && !Object.values(SEASONS).includes(source.season)) {
    throw new AppError(400, `season must be one of ${Object.values(SEASONS).join(', ')}`)
  }
  return {
    goal: source.goal,
    season: source.season ?? null,
    preferences: {
      easiest: flag(prefs.easiest, 'easiest'),
      fewest: flag(prefs.fewest, 'fewest'),
      maxCreditHours: positiveInt(prefs.maxCreditHours, 'maxCreditHours'),
      maxCourses: positiveInt(prefs.maxCourses, 'maxCourses'),
    },
  }
}

const levelOf = (score) =>
  score < DIFFICULTY_THRESHOLDS.EASY
    ? DIFFICULTY_LEVELS.EASY
    : score >= DIFFICULTY_THRESHOLDS.HARD
      ? DIFFICULTY_LEVELS.HARD
      : DIFFICULTY_LEVELS.MEDIUM

// stats: [{ course, total, failed, gradeSum }] from all students' graded records.
// Returns id → { score, level, failRate, averageGrade, averageLetter, records, neutral }.
export function difficultyByCourse(stats) {
  const known = new Map()
  for (const { course, total, failed, gradeSum } of stats) {
    if (total < MIN_RECORDS_FOR_DIFFICULTY) continue
    const failRate = failed / total
    const averageGrade = gradeSum / total
    const gradeScale = (averageGrade - PASSING[0]) / (WORST_GRADE - PASSING[0])
    const score = (failRate + gradeScale) / 2
    known.set(idOf(course), {
      score,
      level: levelOf(score),
      failRate: Number(failRate.toFixed(2)),
      averageGrade: Number(averageGrade.toFixed(2)),
      averageLetter: nearestLetter(averageGrade),
      records: total,
      neutral: false,
    })
  }
  const scores = [...known.values()].map((entry) => entry.score)
  const neutralScore = scores.length
    ? scores.reduce((sum, value) => sum + value, 0) / scores.length
    : FALLBACK_DIFFICULTY
  const neutral = {
    score: neutralScore,
    level: levelOf(neutralScore),
    failRate: null,
    averageGrade: null,
    averageLetter: null,
    records: 0,
    neutral: true,
  }
  return (id) => known.get(idOf(id)) ?? neutral
}

// Is the goal reached in this projection? `projectedRecords` are the changed records.
export function goalReached(goal, projection, projectedRecords) {
  const { probation, bachelorEligible } = projection.projected
  const offProbation =
    probation.status === PROBATION_VIEW.OFF || probation.status === PROBATION_VIEW.NOT_APPLICABLE
  if (goal === GOALS.OFF_PROBATION) return offProbation
  if (goal === GOALS.BACHELOR_ELIGIBLE) {
    return bachelorEligible.status === BACHELOR_ELIGIBILITY.ELIGIBLE
  }
  // Out of advising: not on probation and no failed or unattended course left.
  const statuses = new Map()
  for (const record of projectedRecords) {
    if (!statuses.has(record.course)) statuses.set(record.course, new Set())
    statuses.get(record.course).add(record.status)
  }
  const unresolved = [...statuses.values()].some(
    (set) => !set.has(PASSED) && (set.has(FAILED) || set.has(UNATTENDED)),
  )
  return probation.status !== PROBATION_VIEW.ON && !unresolved
}

// The planner's candidates, each { course, kind: 'retake'|'current'|'add', mandatory,
// difficulty }. Mandatory only for the goals in GOALS_REQUIRING_ALL_UNRESOLVED (S2).
export function buildCandidates(student, goal, { records, courses }, difficulty) {
  const forced = GOALS_REQUIRING_ALL_UNRESOLVED.includes(goal)
  const options = buildWhatIfOptions(student, { records, courses })
  const ids = (status) =>
    new Set(records.filter((r) => r.status === status).map((r) => idOf(r.course)))
  const unattended = ids(UNATTENDED)
  const passed = ids(PASSED)
  const unattendedOpen = (id) => unattended.has(id) && !passed.has(id)
  const list = [
    ...options.retakes.map((course) => ({ course, kind: 'retake', mandatory: forced })),
    ...options.current.map((course) => ({
      course,
      kind: 'current',
      mandatory: forced && unattendedOpen(course._id),
    })),
    // A course whose required courses aren't passed yet can't be suggested.
    ...options.addable
      .filter((course) => !course.missingPrerequisites?.length)
      .map((course) => ({
        course,
        kind: 'add',
        mandatory: forced && unattendedOpen(course._id),
      })),
  ]
  // An unattended course outside the addable window is still required when forced.
  const byId = new Map(courses.map((course) => [idOf(course._id), course]))
  for (const id of unattended) {
    if (!forced || !unattendedOpen(id) || list.some((c) => c.course._id === id)) continue
    const course = byId.get(id)
    // Outside the study plan it can't be added (suggestFromData reports it instead).
    if (!course || !inPlan(course, student.major)) continue
    list.push({
      course: {
        _id: id,
        code: course.code,
        name: course.name ?? null,
        creditHours: course.creditHours,
      },
      kind: 'add',
      mandatory: true,
    })
  }
  return list.map((candidate) => ({ ...candidate, difficulty: difficulty(candidate.course._id) }))
}

const toChanges = (plan) => ({
  grades: plan
    .filter((p) => p.kind !== 'retake')
    .map((p) => ({ course: p.course._id, grade: p.grade })),
  add: plan.filter((p) => p.kind === 'add').map((p) => p.course._id),
  drop: [],
  retakes: plan
    .filter((p) => p.kind === 'retake')
    .map((p) => ({ course: p.course._id, grade: p.grade })),
})

// One check: project the plan and test the goal. Counted so the search stays bounded.
function makeChecker(student, goal, data) {
  const check = (plan) => {
    check.calls += 1
    const changes = toChanges(plan)
    const projection = projectFromData(student, changes, data)
    const reached = goalReached(goal, projection, applyChangesToRecords(data.records, changes))
    return { reached, projection }
  }
  check.calls = 0
  return check
}

const withGrades = (set, gradeOf) => set.map((c) => ({ ...c, grade: gradeOf(c) }))

// The worst uniform passing grade (index into PASSING) that still reaches the goal, or
// null. Binary search: the goal only gets easier as grades improve.
function worstUniformGrade(set, check) {
  if (!check(withGrades(set, () => PASSING[0])).reached) return null
  let lo = 0
  let hi = PASSING.length - 1
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2)
    if (check(withGrades(set, () => PASSING[mid])).reached) lo = mid
    else hi = mid - 1
  }
  return lo
}

// From the uniform grade, lower each course's grade as far as the goal allows,
// hardest course first, so the good grades land on the easier courses.
function refineGrades(set, uniformIndex, check) {
  const index = new Map(set.map((c) => [c.course._id, uniformIndex]))
  const order = [...set].sort((a, b) => b.difficulty.score - a.difficulty.score)
  const planOf = () => withGrades(set, (c) => PASSING[index.get(c.course._id)])
  for (const candidate of order) {
    const id = candidate.course._id
    let lo = index.get(id)
    let hi = PASSING.length - 1
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2)
      index.set(id, mid)
      if (check(planOf()).reached) lo = mid
      else hi = mid - 1
    }
    index.set(id, lo)
  }
  const plan = planOf()
  return { plan, projection: check(plan).projection }
}

const hoursOf = (set) => set.reduce((sum, c) => sum + c.course.creditHours, 0)

// Every subset of `items`, smallest first (size 0, 1, 2, ...), up to `maxSize`.
function* subsetsBySize(items, maxSize) {
  function* choose(start, size, picked) {
    if (picked.length === size) {
      yield picked
      return
    }
    for (let i = start; i <= items.length - (size - picked.length); i += 1) {
      yield* choose(i + 1, size, [...picked, items[i]])
    }
  }
  for (let size = 0; size <= Math.min(maxSize, items.length); size += 1) {
    yield* choose(0, size, [])
  }
}

export function reasonFor(plan) {
  if (!plan.length) return 'Already reached, no changes needed'
  const count = `${plan.length} ${plan.length === 1 ? 'course' : 'courses'}`
  const demanding = [...plan]
    .filter((p) => p.grade < PASSING.at(-1))
    .sort((a, b) => a.grade - b.grade)
  if (!demanding.length) {
    return `${count}, a pass (D) ${plan.length === 1 ? 'is' : 'in each is'} enough`
  }
  const letters = new Set(demanding.map((p) => p.grade))
  if (plan.length > 1 && demanding.length === plan.length && letters.size === 1) {
    return `${count}, needs at least ${letterOf(demanding[0].grade)} in each`
  }
  const needs = demanding
    .slice(0, 2)
    .map((p) => `${letterOf(p.grade)} in ${p.course.code}`)
    .join(' and ')
  return `${count}, needs at least ${needs}`
}

const avgDifficulty = (set) =>
  set.length ? set.reduce((sum, c) => sum + c.difficulty.score, 0) / set.length : 0

// Ranking keys, compared in order (lower first).
const rankKeys = (preferences) => (entry) => [
  preferences.fewest ? entry.set.length : 0,
  preferences.easiest ? Number(avgDifficulty(entry.set).toFixed(2)) : 0,
  -entry.uniform,
  entry.set.length,
  hoursOf(entry.set),
]
const compareBy = (keys) => (a, b) => {
  const ka = keys(a)
  const kb = keys(b)
  for (let i = 0; i < ka.length; i += 1) if (ka[i] !== kb[i]) return ka[i] - kb[i]
  return 0
}

// The search. `limits` = { allowance, maxCourses, maxCreditHours } (null = none).
function searchSets({ candidates, limits, check }) {
  const allowed = candidates.filter(
    (c) => limits.maxCreditHours == null || c.course.creditHours <= limits.maxCreditHours,
  )
  const mandatory = allowed.filter((c) => c.mandatory)
  if (mandatory.length < candidates.filter((c) => c.mandatory).length) return []
  const optional = allowed
    .filter((c) => !c.mandatory)
    .sort(
      (a, b) =>
        KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
        a.difficulty.score - b.difficulty.score ||
        b.course.creditHours - a.course.creditHours,
    )
    .slice(0, MAX_OPTIONAL_CANDIDATES)
  const maxExtra =
    limits.maxCourses == null ? optional.length : limits.maxCourses - mandatory.length
  if (maxExtra < 0) return []

  const found = []
  let tried = 0
  for (const extra of subsetsBySize(optional, maxExtra)) {
    if (tried >= MAX_COMBINATIONS) break
    tried += 1
    const set = [...mandatory, ...extra]
    if (limits.allowance != null && hoursOf(set) > limits.allowance) continue
    const uniform = worstUniformGrade(set, check)
    if (uniform != null) found.push({ set, uniform })
  }
  return found
}

// Up to MAX_SUGGESTIONS plans that show the trade-off: first the trade-off front (no
// pick is beaten by another on both size and grades), then different size/grade
// profiles, then anything left.
export function pickSuggestions(found, preferences) {
  const sorted = [...found].sort(compareBy(rankKeys(preferences)))
  const picked = []
  const profile = (entry) => `${entry.set.length}:${entry.uniform}`
  const dominated = (entry) =>
    picked.some((p) => p.set.length <= entry.set.length && p.uniform >= entry.uniform)
  for (const entry of sorted) {
    if (picked.length < MAX_SUGGESTIONS && !dominated(entry)) picked.push(entry)
  }
  for (const entry of sorted) {
    if (picked.length >= MAX_SUGGESTIONS) break
    if (!picked.includes(entry) && !picked.some((p) => profile(p) === profile(entry))) {
      picked.push(entry)
    }
  }
  for (const entry of sorted) {
    if (picked.length >= MAX_SUGGESTIONS) break
    if (!picked.includes(entry)) picked.push(entry)
  }
  return picked.sort(compareBy(rankKeys(preferences)))
}

// Codes of unattended, never-passed courses that aren't in the student's study plan.
function unattendedOutsidePlan(student, { records, courses }) {
  const byId = new Map(courses.map((course) => [idOf(course._id), course]))
  const passed = new Set(records.filter((r) => r.status === PASSED).map((r) => idOf(r.course)))
  const codes = new Set()
  for (const record of records) {
    const id = idOf(record.course)
    const course = byId.get(id)
    if (record.status !== UNATTENDED || passed.has(id) || !course) continue
    if (!inPlan(course, student.major)) codes.add(course.code)
  }
  return [...codes].sort()
}

const blocked = (constraint, value) => ({
  constraint,
  message: SUGGESTION_MESSAGES.BLOCKED[constraint](value),
})

// Pure core. `data` = { records, courses, stats }.
export function suggestFromData(student, { goal, preferences, season = null }, data) {
  const check = makeChecker(student, goal, data)
  const baseline = projectFromData(student, toChanges([]), data)
  const allowance = baseline.current.nextTermAllowance.allowance
  const result = (extra) => ({ goal, allowance, ...extra, checks: check.calls })

  if (
    goal === GOALS.OUT_OF_ADVISING &&
    (student.advisingReasons ?? []).some((r) => GRADE_UNREACHABLE_ADVISING_REASONS.includes(r))
  ) {
    return result({
      reached: false,
      blockedBy: blocked(CONSTRAINTS.ADVISING_REASON),
      suggestions: [],
    })
  }
  if (
    goal === GOALS.BACHELOR_ELIGIBLE &&
    baseline.current.bachelorEligible.status === BACHELOR_ELIGIBILITY.CANNOT_BE_DETERMINED
  ) {
    return result({ reached: false, blockedBy: blocked(CONSTRAINTS.MAJOR), suggestions: [] })
  }

  if (goal === GOALS.OUT_OF_ADVISING) {
    const outsidePlan = unattendedOutsidePlan(student, data)
    if (outsidePlan.length) {
      return result({
        reached: false,
        blockedBy: blocked(CONSTRAINTS.NOT_IN_PLAN, outsidePlan.join(', ')),
        suggestions: [],
      })
    }
  }

  const difficulty = difficultyByCourse(data.stats ?? [])
  const byId = new Map(data.courses.map((course) => [idOf(course._id), course]))
  // Current courses are taught this term, so the season filter never drops them.
  const candidates = buildCandidates(student, goal, data, difficulty).filter(
    (candidate) =>
      !season ||
      candidate.kind === 'current' ||
      taughtInSeason(byId.get(candidate.course._id) ?? {}, student.major, season),
  )
  const limits = {
    allowance: PLAN_HOURS_COUNT_ALL_COURSES ? allowance : null,
    maxCourses: preferences.maxCourses,
    maxCreditHours: preferences.maxCreditHours,
  }
  const alreadyReached = goalReached(
    goal,
    baseline,
    applyChangesToRecords(data.records, toChanges([])),
  )
  const found = searchSets({ candidates, limits, check })

  if (!found.length) {
    // Which limit blocks it? Lift one at a time; otherwise grades alone can't do it.
    let blockedBy = blocked(CONSTRAINTS.GRADES)
    for (const key of [
      CONSTRAINTS.MAX_COURSES,
      CONSTRAINTS.MAX_CREDIT_HOURS,
      CONSTRAINTS.ALLOWANCE,
    ]) {
      if (limits[key] == null) continue
      if (searchSets({ candidates, limits: { ...limits, [key]: null }, check }).length) {
        blockedBy = blocked(key, limits[key])
        break
      }
    }
    return result({ reached: alreadyReached, alreadyReached, blockedBy, suggestions: [] })
  }

  const suggestions = pickSuggestions(found, preferences).map(({ set, uniform }) => {
    const { plan, projection } = refineGrades(set, uniform, check)
    return {
      courses: plan.map((p) => ({
        ...p.course,
        kind: p.kind,
        mandatory: p.mandatory,
        grade: p.grade,
        letter: letterOf(p.grade),
        difficulty: p.difficulty,
      })),
      totalHours: hoursOf(plan),
      reason: reasonFor(plan),
      projected: projection.projected,
      changes: toChanges(plan),
    }
  })
  return result({ reached: true, alreadyReached, blockedBy: null, suggestions })
}

// ---- Database access ----

// Fail rate and grade totals per course, from every student's graded records.
async function loadCourseStats(courseIds) {
  return AcademicRecord.aggregate([
    { $match: { course: { $in: courseIds }, status: { $in: [PASSED, FAILED] } } },
    {
      $group: {
        _id: '$course',
        total: { $sum: 1 },
        failed: { $sum: { $cond: [{ $eq: ['$status', FAILED] }, 1, 0] } },
        gradeSum: { $sum: '$grade' },
      },
    },
    { $project: { _id: 0, course: '$_id', total: 1, failed: 1, gradeSum: 1 } },
  ])
}

// POST /api/students/:id/what-if/suggestions. Order: student (400/404), access (403),
// body (400). Read-only.
export async function suggestPlans({ user, studentId, body }) {
  const student = await findStudent(studentId)
  const reason = accessBlockReason(user, student)
  if (reason) throw new AppError(403, reason)
  const request = parseSuggestionRequest(body)
  const { records, courses } = await loadProjectionData(student)
  const stats = await loadCourseStats(courses.map((course) => course._id))
  const { checks, ...result } = suggestFromData(student, request, { records, courses, stats })
  return { ...result, preferences: request.preferences, checksRun: checks }
}
