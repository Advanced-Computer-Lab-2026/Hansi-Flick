import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import ConfirmDialog from '@/components/ConfirmDialog'
import EmptyState from '@/components/EmptyState'
import StatusBadge from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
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
const NOTE =
  'Try different grades and see how GPA, probation and the allowance change. Nothing is saved, and a retake replaces the failed grade.'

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
      <SelectTrigger className="w-36" aria-label={label}>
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
              <TableCell className="whitespace-normal">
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
              <TableCell className="whitespace-normal">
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
                  <TableCell className="font-medium whitespace-normal">
                    <div className="flex flex-wrap items-center gap-2">
                      {row.label}
                      {changed && <StatusBadge label="Changed" tone="warning" />}
                    </div>
                  </TableCell>
                  <TableCell className="whitespace-normal">{row.render(result.current)}</TableCell>
                  <TableCell
                    className={changed ? 'font-semibold whitespace-normal' : 'whitespace-normal'}
                  >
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
    () => new Map((options?.addable ?? []).map((course) => [course._id, course])),
    [options],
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
    </div>
  )
}
