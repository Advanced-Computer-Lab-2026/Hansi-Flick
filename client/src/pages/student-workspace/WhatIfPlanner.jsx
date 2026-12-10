import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import ConfirmDialog from '@/components/ConfirmDialog'
import EmptyState from '@/components/EmptyState'
import StatusBadge from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { GRADE_SCALE } from '@/constants'
import api, { getErrorMessage } from '@/lib/api'
import {
  describeAllowance,
  eligibilityBadge,
  summarizeEligibility,
} from './advising-details-format'

// Owner: Mohy (MS3 What-if). Simulates grades, added/dropped courses and retakes for one
// student and shows current vs projected GPA, probation, next-semester allowance and
// bachelor eligibility. Used on the student's Academic record page and in the Student
// Workspace. Nothing is saved: the server only calculates.

const RECALCULATE_DELAY_MS = 400
const NO_GRADE = 'none'
const NOTE = 'Simulation only, nothing is saved. Assumes a retake replaces the failed grade.'

const PROBATION_BADGES = Object.freeze({
  onProbation: { label: 'On probation', tone: 'danger' },
  notOnProbation: { label: 'Not on probation', tone: 'success' },
  notApplicable: { label: 'Not applicable', tone: 'neutral' },
  unknown: { label: 'Unknown', tone: 'neutral' },
})

const EMPTY_CHANGES = Object.freeze({ grades: {}, retakes: {}, add: [], drop: [] })

const formatGpa = (gpa) => (gpa == null ? '—' : gpa.toFixed(2))

// The POST body: only courses with a chosen grade are sent.
function toRequestBody(changes) {
  const graded = (map) =>
    Object.entries(map)
      .filter(([course, grade]) => grade !== NO_GRADE && !changes.drop.includes(course))
      .map(([course, grade]) => ({ course, grade: Number(grade) }))
  return {
    grades: graded(changes.grades),
    retakes: graded(changes.retakes),
    add: changes.add,
    drop: changes.drop,
  }
}

const hasChanges = (changes) =>
  changes.add.length > 0 ||
  changes.drop.length > 0 ||
  Object.values(changes.grades).some((grade) => grade !== NO_GRADE) ||
  Object.values(changes.retakes).some((grade) => grade !== NO_GRADE)

function GradeSelect({ value, onChange, placeholder, label, disabled }) {
  return (
    <Select value={value ?? NO_GRADE} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger className="w-44" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NO_GRADE}>{placeholder}</SelectItem>
        {GRADE_SCALE.map(({ letter, value: points }) => (
          <SelectItem key={letter} value={String(points)}>
            {letter} ({points.toFixed(1)})
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

function CourseCell({ course }) {
  return (
    <div className="space-y-0.5">
      <span className="font-mono text-sm">{course.code}</span>
      <p className="text-xs text-muted-foreground">
        {course.name ?? 'Course'} · {course.creditHours} credit hours
      </p>
    </div>
  )
}

function Section({ title, description, children }) {
  return (
    <section className="space-y-3 rounded-xl border bg-card p-5" aria-label={title}>
      <div className="space-y-1">
        <h3 className="font-display text-base font-semibold">{title}</h3>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {children}
    </section>
  )
}

function CurrentCourses({ courses, added, changes, setChanges, onRemoveAdded }) {
  const setGrade = (id, grade) =>
    setChanges((prev) => ({ ...prev, grades: { ...prev.grades, [id]: grade } }))
  const toggleDrop = (id) =>
    setChanges((prev) => {
      // The expected grade is kept (not sent while dropped), so Undo drop restores it.
      const dropped = prev.drop.includes(id)
      return {
        ...prev,
        drop: dropped ? prev.drop.filter((value) => value !== id) : [...prev.drop, id],
      }
    })
  const rows = [
    ...courses.map((course) => ({ course, added: false })),
    ...added.map((course) => ({ course, added: true })),
  ]
  if (!rows.length) {
    return (
      <EmptyState
        title="No current courses"
        description="Add a course below to simulate its grade."
      />
    )
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Course</TableHead>
          <TableHead>Expected grade</TableHead>
          <TableHead className="text-right">Action</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map(({ course, added: isAdded }) => {
          const dropped = changes.drop.includes(course._id)
          return (
            <TableRow key={course._id} className={dropped || isAdded ? 'bg-muted' : undefined}>
              <TableCell>
                <div className="flex flex-wrap items-center gap-2">
                  <CourseCell course={course} />
                  {isAdded && <StatusBadge label="Added" tone="info" />}
                  {dropped && <StatusBadge label="Dropped" tone="warning" />}
                </div>
              </TableCell>
              <TableCell>
                <GradeSelect
                  value={changes.grades[course._id]}
                  onChange={(grade) => setGrade(course._id, grade)}
                  placeholder="No grade yet"
                  label={`Expected grade for ${course.code}`}
                  disabled={dropped}
                />
              </TableCell>
              <TableCell className="text-right">
                {isAdded ? (
                  <Button variant="outline" size="sm" onClick={() => onRemoveAdded(course)}>
                    Remove
                  </Button>
                ) : (
                  <Button variant="outline" size="sm" onClick={() => toggleDrop(course._id)}>
                    {dropped ? 'Undo drop' : 'Drop'}
                  </Button>
                )}
              </TableCell>
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}

function Retakes({ courses, changes, setChanges }) {
  if (!courses.length) {
    return <EmptyState title="No failed courses" description="There is nothing to retake." />
  }
  const setGrade = (id, grade) =>
    setChanges((prev) => ({ ...prev, retakes: { ...prev.retakes, [id]: grade } }))
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Course</TableHead>
          <TableHead>Failed grade</TableHead>
          <TableHead>Retake grade</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {courses.map((course) => {
          const grade = changes.retakes[course._id]
          const retaking = grade != null && grade !== NO_GRADE
          return (
            <TableRow key={course._id} className={retaking ? 'bg-muted' : undefined}>
              <TableCell>
                <div className="flex flex-wrap items-center gap-2">
                  <CourseCell course={course} />
                  {course.inProgress && <StatusBadge label="In progress" tone="info" />}
                  {retaking && <StatusBadge label="Retake" tone="warning" />}
                </div>
              </TableCell>
              <TableCell className="font-mono">{course.failedGrade.toFixed(1)}</TableCell>
              <TableCell>
                <GradeSelect
                  value={grade}
                  onChange={(value) => setGrade(course._id, value)}
                  placeholder="Not retaking"
                  label={`Retake grade for ${course.code}`}
                />
              </TableCell>
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}

function AddCourse({ courses, onAdd }) {
  if (!courses.length) {
    return <p className="text-sm text-muted-foreground">No other courses can be added.</p>
  }
  return (
    <Select value="" onValueChange={onAdd}>
      <SelectTrigger className="w-full sm:w-96" aria-label="Add a course">
        <SelectValue placeholder="Add a course" />
      </SelectTrigger>
      <SelectContent>
        {courses.map((course) => (
          <SelectItem key={course._id} value={course._id}>
            <span className="font-mono">{course.code}</span> {course.name} · semester{' '}
            {course.semester}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

function ProbationCell({ probation }) {
  const badge = PROBATION_BADGES[probation?.status] ?? PROBATION_BADGES.unknown
  return <StatusBadge {...badge} />
}

function AllowanceCell({ allowance }) {
  const { value, detail } = describeAllowance(allowance)
  return (
    <div className="space-y-0.5">
      <p className="text-sm font-medium">{value}</p>
      {detail && <p className="text-xs text-muted-foreground">{detail}</p>}
    </div>
  )
}

function EligibilityCell({ eligibility }) {
  return (
    <div className="space-y-1">
      <StatusBadge {...eligibilityBadge(eligibility?.status)} />
      <p className="text-xs text-muted-foreground">{summarizeEligibility(eligibility)}</p>
    </div>
  )
}

const RESULT_ROWS = [
  {
    key: 'gpa',
    label: 'GPA',
    same: (a, b) => a.gpa === b.gpa,
    render: (side) => <span className="font-mono">{formatGpa(side.gpa)}</span>,
  },
  {
    key: 'probation',
    label: 'Probation',
    same: (a, b) => a.probation?.status === b.probation?.status,
    render: (side) => <ProbationCell probation={side.probation} />,
  },
  {
    key: 'allowance',
    label: 'Next-term allowance',
    same: (a, b) => a.nextTermAllowance?.allowance === b.nextTermAllowance?.allowance,
    render: (side) => <AllowanceCell allowance={side.nextTermAllowance} />,
  },
  {
    key: 'bachelor',
    label: 'Bachelor eligibility',
    same: (a, b) => a.bachelorEligible?.status === b.bachelorEligible?.status,
    render: (side) => <EligibilityCell eligibility={side.bachelorEligible} />,
  },
]

function Results({ result, calculating, failed }) {
  if (failed) {
    return (
      <Section title="Results">
        <p role="alert" className="text-sm text-destructive">
          {failed.replace(/\.$/, '')}. Change or undo the last edit to see results again.
        </p>
      </Section>
    )
  }
  if (!result) return <Skeleton className="h-56 w-full" />
  return (
    <Section
      title="Results"
      description={`Judged for semester ${result.semester}. Changed rows are highlighted.`}
    >
      <div aria-busy={calculating} className={calculating ? 'opacity-60' : undefined}>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead />
              <TableHead>Current</TableHead>
              <TableHead>Projected</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {RESULT_ROWS.map((row) => {
              const changed = !row.same(result.current, result.projected)
              return (
                <TableRow key={row.key} className={changed ? 'bg-muted' : undefined}>
                  <TableCell className="font-medium">
                    <div className="flex flex-wrap items-center gap-2">
                      {row.label}
                      {changed && <StatusBadge label="Changed" tone="warning" />}
                    </div>
                  </TableCell>
                  <TableCell>{row.render(result.current)}</TableCell>
                  <TableCell className={changed ? 'font-semibold' : undefined}>
                    {row.render(result.projected)}
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>
    </Section>
  )
}

// ---- Step 3: suggest the best plan ----

const GOAL_OPTIONS = [
  { value: 'offProbation', label: 'Off probation' },
  { value: 'outOfAdvising', label: 'Out of advising' },
  { value: 'bachelorEligible', label: 'Bachelor eligible' },
]
const KIND_BADGES = Object.freeze({
  retake: { label: 'Retake', tone: 'warning' },
  current: { label: 'Current', tone: 'neutral' },
  add: { label: 'Added', tone: 'info' },
})

const toNumberOrNull = (value) => (value === '' ? null : Number(value))

// "hard · 35% failed, avg C+", from all students' graded records.
const describeDifficulty = (difficulty) => {
  if (!difficulty) return 'no data'
  if (difficulty.neutral) return `${difficulty.level} · not enough records`
  return `${difficulty.level} · ${Math.round(difficulty.failRate * 100)}% failed, avg ${difficulty.averageLetter}`
}

function SuggestionCard({ index, suggestion, onApply }) {
  const { projected } = suggestion
  return (
    <div className="space-y-3 rounded-xl border p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h4 className="font-display text-sm font-semibold">Plan {index + 1}</h4>
          <p className="text-sm text-muted-foreground">
            {suggestion.reason} · {suggestion.totalHours} credit hours
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={() => onApply(suggestion)}>
          Apply
        </Button>
      </div>
      {suggestion.courses.length > 0 && (
        <ul className="space-y-1 text-sm">
          {suggestion.courses.map((course) => (
            <li key={course._id} className="flex flex-wrap items-center gap-2">
              <span className="font-mono">{course.code}</span>
              <StatusBadge {...KIND_BADGES[course.kind]} />
              <span>
                at least {course.letter} ({course.grade.toFixed(1)})
              </span>
              <span className="text-muted-foreground">
                · {describeDifficulty(course.difficulty)}
              </span>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span>
          GPA <span className="font-mono">{formatGpa(projected.gpa)}</span>
        </span>
        <ProbationCell probation={projected.probation} />
        <span className="text-muted-foreground">
          {describeAllowance(projected.nextTermAllowance).value}
        </span>
        <StatusBadge {...eligibilityBadge(projected.bachelorEligible?.status)} />
      </div>
    </div>
  )
}

function SuggestPanel({ studentId, onApply }) {
  const [goal, setGoal] = useState(GOAL_OPTIONS[0].value)
  const [easiest, setEasiest] = useState(false)
  const [fewest, setFewest] = useState(false)
  const [maxCreditHours, setMaxCreditHours] = useState('')
  const [maxCourses, setMaxCourses] = useState('')
  const [loading, setLoading] = useState(false)
  const [response, setResponse] = useState(null)
  // Suggestions belong to the goal and preferences they were made for.
  const changed = (setter) => (value) => {
    setter(value)
    setResponse(null)
  }

  const suggest = () => {
    setLoading(true)
    api
      .post(`/students/${studentId}/what-if/suggestions`, {
        goal,
        preferences: {
          easiest,
          fewest,
          maxCreditHours: toNumberOrNull(maxCreditHours),
          maxCourses: toNumberOrNull(maxCourses),
        },
      })
      .then(({ data }) => {
        setResponse(data)
        toast.success(
          data.suggestions.length
            ? `Found ${data.suggestions.length} plan${data.suggestions.length === 1 ? '' : 's'}`
            : 'No plan reaches this goal',
        )
      })
      .catch((error) => toast.error(getErrorMessage(error, 'Could not suggest a plan')))
      .finally(() => setLoading(false))
  }

  return (
    <Section
      title="Suggest the best plan"
      description="Finds up to three plans with the lowest passing grades that still reach the goal, within the next-term allowance. Out of advising needs every failed and unattended course passed; the other goals may leave them out. Difficulty comes from all students' grades."
    >
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="space-y-2">
          <Label htmlFor="what-if-goal">Goal</Label>
          <Select value={goal} onValueChange={changed(setGoal)}>
            <SelectTrigger id="what-if-goal" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {GOAL_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="what-if-max-hours">Max credit hours per course</Label>
          <Input
            id="what-if-max-hours"
            type="number"
            min={1}
            placeholder="No limit"
            value={maxCreditHours}
            onChange={(event) => changed(setMaxCreditHours)(event.target.value)}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="what-if-max-courses">Max number of courses</Label>
          <Input
            id="what-if-max-courses"
            type="number"
            min={1}
            placeholder="No limit"
            value={maxCourses}
            onChange={(event) => changed(setMaxCourses)(event.target.value)}
          />
        </div>
        <div className="space-y-3 pt-1">
          <div className="flex items-center gap-2">
            <Checkbox
              id="what-if-easiest"
              checked={easiest}
              onCheckedChange={(value) => changed(setEasiest)(value === true)}
            />
            <Label htmlFor="what-if-easiest">Easiest courses</Label>
          </div>
          <div className="flex items-center gap-2">
            <Checkbox
              id="what-if-fewest"
              checked={fewest}
              onCheckedChange={(value) => changed(setFewest)(value === true)}
            />
            <Label htmlFor="what-if-fewest">Fewest courses</Label>
          </div>
        </div>
      </div>
      <Button onClick={suggest} disabled={loading}>
        Suggest the best plan
      </Button>
      {loading ? (
        <Skeleton className="h-32 w-full" />
      ) : response?.blockedBy ? (
        <EmptyState title="Goal can't be reached" description={response.blockedBy.message} />
      ) : response ? (
        <div className="space-y-3">
          {response.alreadyReached && (
            <p className="text-sm text-muted-foreground">
              The goal is already reached with no changes. These plans keep it reached.
            </p>
          )}
          {response.suggestions.map((suggestion, index) => (
            <SuggestionCard
              key={suggestion.courses.map((course) => course._id).join('-') || 'none'}
              index={index}
              suggestion={suggestion}
              onApply={onApply}
            />
          ))}
        </div>
      ) : null}
    </Section>
  )
}

export default function WhatIfPlanner({ studentId }) {
  const [options, setOptions] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [reload, setReload] = useState(0)
  const [changes, setChanges] = useState(EMPTY_CHANGES)
  const [result, setResult] = useState(null)
  const [failed, setFailed] = useState(null)
  const [calculating, setCalculating] = useState(false)
  const [confirmReset, setConfirmReset] = useState(false)
  const [removing, setRemoving] = useState(null)
  // Courses a suggestion adds that the "Add a course" list doesn't hold (unattended).
  const [extraCourses, setExtraCourses] = useState([])
  const [pendingApply, setPendingApply] = useState(null)

  useEffect(() => {
    const controller = new AbortController()
    api
      .get(`/students/${studentId}/what-if/options`, { signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) setOptions(data)
      })
      .catch((error) => {
        if (controller.signal.aborted) return
        const message = getErrorMessage(error, 'Could not load the what-if planner')
        setLoadError(message)
        toast.error(message)
      })
    return () => controller.abort()
  }, [studentId, reload])

  // Debounced recalculation on every change (and once on load).
  useEffect(() => {
    if (!options) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      setCalculating(true)
      api
        .post(`/students/${studentId}/what-if`, toRequestBody(changes), {
          signal: controller.signal,
        })
        .then(({ data }) => {
          if (controller.signal.aborted) return
          setResult(data)
          setFailed(null)
        })
        .catch((error) => {
          if (controller.signal.aborted) return
          // The old numbers no longer match the inputs on screen.
          const message = getErrorMessage(error, 'Could not recalculate')
          setFailed(message)
          toast.error(message)
        })
        .finally(() => {
          if (!controller.signal.aborted) setCalculating(false)
        })
    }, RECALCULATE_DELAY_MS)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [options, changes, studentId])

  const courseById = useMemo(
    () =>
      new Map([...(options?.addable ?? []), ...extraCourses].map((course) => [course._id, course])),
    [options, extraCourses],
  )
  const added = changes.add.map((id) => courseById.get(id)).filter(Boolean)
  const addable = (options?.addable ?? []).filter((course) => !changes.add.includes(course._id))

  const addCourse = (id) =>
    setChanges((prev) => (prev.add.includes(id) ? prev : { ...prev, add: [...prev.add, id] }))
  const removeAdded = (course) =>
    setChanges((prev) => {
      const grades = { ...prev.grades }
      delete grades[course._id]
      return { ...prev, grades, add: prev.add.filter((id) => id !== course._id) }
    })

  const applySuggestion = (suggestion) => {
    const gradeMap = (list) =>
      Object.fromEntries(list.map((entry) => [entry.course, String(entry.grade)]))
    setExtraCourses(suggestion.courses.filter((course) => course.kind === 'add'))
    setChanges({
      grades: gradeMap(suggestion.changes.grades),
      retakes: gradeMap(suggestion.changes.retakes),
      add: suggestion.changes.add,
      drop: [],
    })
    toast.success('Plan applied to the simulation')
  }
  const requestApply = (suggestion) =>
    hasChanges(changes) ? setPendingApply(suggestion) : applySuggestion(suggestion)

  if (loadError) {
    return (
      <div role="alert">
        <EmptyState
          title="Could not load the what-if planner"
          description={loadError}
          action={
            <Button
              variant="outline"
              onClick={() => {
                setLoadError('')
                setReload((value) => value + 1)
              }}
            >
              Try again
            </Button>
          }
        />
      </div>
    )
  }
  if (!options) {
    return (
      <div className="space-y-5">
        <Skeleton className="h-10 w-2/3" />
        <Skeleton className="h-48 w-full" />
        <Skeleton className="h-56 w-full" />
      </div>
    )
  }

  const nothingToSimulate =
    !options.current.length && !options.retakes.length && !options.addable.length

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="text-sm text-muted-foreground">{NOTE}</p>
        <Button
          variant="outline"
          disabled={!hasChanges(changes)}
          onClick={() => setConfirmReset(true)}
        >
          Reset
        </Button>
      </div>

      {nothingToSimulate ? (
        <EmptyState
          title="Nothing to simulate"
          description="This student has no current courses, failed courses or courses to add."
        />
      ) : (
        <div className="grid gap-5 xl:grid-cols-2">
          <div className="space-y-5">
            <Section
              title="Current courses"
              description="Choose an expected grade, drop a course or add one."
            >
              <CurrentCourses
                courses={options.current}
                added={added}
                changes={changes}
                setChanges={setChanges}
                onRemoveAdded={setRemoving}
              />
              <AddCourse courses={addable} onAdd={addCourse} />
            </Section>
            <Section
              title="Retakes"
              description="Choose an expected grade to retake a failed course."
            >
              <Retakes courses={options.retakes} changes={changes} setChanges={setChanges} />
            </Section>
          </div>
          <Results result={result} calculating={calculating} failed={failed} />
        </div>
      )}

      <SuggestPanel studentId={studentId} onApply={requestApply} />

      <ConfirmDialog
        open={confirmReset}
        onOpenChange={setConfirmReset}
        title="Reset the simulation?"
        description="Every expected grade, retake, added and dropped course is cleared. Nothing was saved."
        confirmLabel="Reset"
        destructive
        onConfirm={() => {
          setChanges(EMPTY_CHANGES)
          toast.success('Simulation reset')
        }}
      />
      <ConfirmDialog
        open={Boolean(removing)}
        onOpenChange={(open) => !open && setRemoving(null)}
        title={`Remove ${removing?.code ?? 'this course'}?`}
        description="The course and its expected grade are taken out of the simulation."
        confirmLabel="Remove course"
        destructive
        onConfirm={() => {
          removeAdded(removing)
          toast.success(`${removing.code} removed from the simulation`)
        }}
      />
      <ConfirmDialog
        open={Boolean(pendingApply)}
        onOpenChange={(open) => !open && setPendingApply(null)}
        title="Replace the current simulation?"
        description="Your expected grades, retakes, added and dropped courses are replaced by this plan. Nothing is saved."
        confirmLabel="Apply plan"
        onConfirm={() => applySuggestion(pendingApply)}
      />
    </div>
  )
}
