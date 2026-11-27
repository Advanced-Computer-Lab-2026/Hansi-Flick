import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import DataTable from '@/components/DataTable'
import EmptyState from '@/components/EmptyState'
import StatCard, { StatGroup } from '@/components/StatCard'
import StatusBadge from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import {
  COURSE_RECORD_STATUS,
  COURSE_RECORD_STATUS_LABELS,
  MAJOR_LABELS,
  SEASON_LABELS,
} from '@/constants'
import api, { getErrorMessage } from '@/lib/api'

const courseColumns = [
  {
    accessorKey: 'code',
    header: 'Code',
    cell: ({ getValue }) => <span className="font-mono">{getValue() ?? '—'}</span>,
  },
  {
    accessorKey: 'name',
    header: 'Course',
    cell: ({ row }) => (
      <div className="min-w-44">
        <span className="font-medium">{row.original.name}</span>
        {row.original.electiveSlot && (
          <p className="mt-1 text-xs text-muted-foreground">
            Semester {row.original.electiveSlot.semester} · {row.original.electiveSlot.name}
          </p>
        )}
      </div>
    ),
  },
  {
    accessorKey: 'creditHours',
    header: 'Credit hours',
    cell: ({ getValue }) => getValue() ?? 'Not recorded',
  },
]

// Current courses: the term is in the section title, so no term column. A course
// taken before (e.g. failed, now retaken) gets a Retake tag; the Transcript has its grades.
const isRetake = (row) => row.attempts.some((a) => a.status !== COURSE_RECORD_STATUS.CURRENT)

const currentCourseColumns = courseColumns.map((column) =>
  column.accessorKey === 'name'
    ? {
        ...column,
        cell: (context) => (
          <span className="flex min-w-44 flex-wrap items-center gap-2">
            {column.cell(context)}
            {isRetake(context.row.original) && <StatusBadge label="Retake" tone="info" />}
          </span>
        ),
      }
    : column,
)

// "2026/2027 Winter", from the current attempts (more than one term is listed).
const currentTermOf = (rows) =>
  [
    ...new Set(
      rows.flatMap((row) =>
        row.attempts
          .filter((a) => a.status === COURSE_RECORD_STATUS.CURRENT)
          .map((a) => `${a.academicYear} ${SEASON_LABELS[a.season] ?? a.season}`),
      ),
    ),
  ].join(', ')

// A failed attempt shows just its Failed tag; its grade is on the Transcript. Search
// still finds it.
const attemptsColumn = {
  id: 'attempts',
  header: 'Recorded attempts and grades',
  accessorFn: (row) =>
    row.attempts
      .map(
        (a) =>
          `${a.academicYear} ${SEASON_LABELS[a.season]} ${COURSE_RECORD_STATUS_LABELS[a.status]} ${a.grade ?? ''}`,
      )
      .join(' '),
  cell: ({ row }) =>
    row.original.attempts.length ? (
      <ul className="min-w-64 space-y-2">
        {row.original.attempts.map((attempt) => (
          <li key={attempt._id} className="flex flex-wrap items-center gap-2">
            <span className="text-xs text-muted-foreground">
              {attempt.academicYear} · {SEASON_LABELS[attempt.season] ?? attempt.season}
            </span>
            <StatusBadge status={attempt.status} />
            {attempt.status !== COURSE_RECORD_STATUS.FAILED && (
              <span className="font-mono">{attempt.grade ?? 'Not graded'}</span>
            )}
          </li>
        ))}
      </ul>
    ) : (
      <span className="text-muted-foreground">Not taken</span>
    ),
}

// Completed courses: the attempts split into Term and Grade, one line per attempt in
// the same order, so an earlier Failed attempt lines up with its grade. Only Passed
// goes untagged. Term also carries the status words, so search still finds them.
const termColumn = {
  id: 'term',
  header: 'Term',
  accessorFn: (row) =>
    row.attempts
      .map(
        (a) =>
          `${a.academicYear} ${SEASON_LABELS[a.season]} ${COURSE_RECORD_STATUS_LABELS[a.status]}`,
      )
      .join(' '),
  cell: ({ row }) => (
    <ul className="space-y-2">
      {row.original.attempts.map((attempt) => (
        <li key={attempt._id} className="flex h-6 items-center whitespace-nowrap">
          {attempt.academicYear} · {SEASON_LABELS[attempt.season] ?? attempt.season}
        </li>
      ))}
    </ul>
  ),
}

const gradeColumn = {
  id: 'grade',
  header: 'Grade',
  // Sorts by the passing grade.
  accessorFn: (row) =>
    row.attempts.find((a) => a.status === COURSE_RECORD_STATUS.PASSED)?.grade ?? null,
  cell: ({ row }) => (
    <ul className="space-y-2">
      {row.original.attempts.map((attempt) => (
        <li key={attempt._id} className="flex h-6 items-center gap-2">
          {/* Only the passing grade; an earlier attempt shows just its tag (e.g. Failed). */}
          {attempt.status === COURSE_RECORD_STATUS.PASSED ? (
            <span className="font-mono">{attempt.grade ?? 'Not graded'}</span>
          ) : (
            <StatusBadge status={attempt.status} />
          )}
        </li>
      ))}
    </ul>
  ),
}

const remainingColumns = [
  ...courseColumns,
  {
    accessorKey: 'semester',
    header: 'Semester',
    cell: ({ getValue }) => getValue() ?? 'Not fixed',
  },
  {
    id: 'prerequisites',
    header: 'Prerequisites',
    accessorFn: (row) => row.prerequisites?.map((p) => p.code ?? p.name).join(', ') ?? '',
    cell: ({ row }) => {
      const { kind, prerequisites } = row.original
      if (kind === 'electiveSlot') return 'Depends on chosen course; see elective options'
      if (prerequisites == null) return 'Not recorded'
      return prerequisites.length ? (
        <ul className="min-w-44 space-y-1">
          {prerequisites.map((p) => (
            <li key={p._id}>
              <span className="font-mono">{p.code}</span>
              {p.code && ' — '}
              {p.name}
            </li>
          ))}
        </ul>
      ) : (
        'None'
      )
    },
  },
  {
    id: 'offeringSeasons',
    header: 'Offering season',
    accessorFn: (row) =>
      row.offeringSeasons?.map((season) => SEASON_LABELS[season] ?? season).join(', ') ?? '',
    cell: ({ row, getValue }) =>
      row.original.kind === 'electiveSlot'
        ? 'Depends on chosen course; see elective options'
        : getValue() || 'Not recorded',
  },
  attemptsColumn,
]

// Owner: Mohy. Same read-only view for the student's own page and staff workspace.
export default function AcademicHistory({ studentId }) {
  // A new target gets fresh state immediately, before the next request completes.
  return <History key={studentId} studentId={studentId} />
}

function History({ studentId }) {
  const [result, setResult] = useState(null)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(true)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    api
      .get(`/students/${encodeURIComponent(studentId)}/academic-history`, {
        signal: controller.signal,
      })
      .then(({ data }) => {
        if (controller.signal.aborted) return
        setResult(data)
        if (reload) toast.success('Academic history refreshed')
      })
      .catch((failure) => {
        if (controller.signal.aborted) return
        const message = getErrorMessage(failure, 'Could not load academic history')
        setError({ message, status: failure.response?.status })
        toast.error(message)
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [studentId, reload])

  const refresh = () => {
    setResult(null)
    setError(null)
    setLoading(true)
    setReload((value) => value + 1)
  }

  if (loading)
    return (
      <div role="status" aria-label="Loading academic history" className="space-y-5">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-64 w-full" />
        <span className="sr-only">Loading academic history</span>
      </div>
    )
  if (error)
    return (
      <div role="alert">
        <EmptyState
          title={error.status === 403 ? 'Access restricted' : 'Academic history unavailable'}
          description={error.message}
          action={
            <Button variant="outline" onClick={refresh}>
              Try again
            </Button>
          }
        />
      </div>
    )
  if (!result) return null
  const { student, completed, current, remaining, electiveOptions, otherAttempts, issues } = result
  const currentTerm = currentTermOf(current)
  return (
    <div className="space-y-9">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-semibold">{student.fullName}</h2>
          <p className="mt-1 font-mono text-sm text-muted-foreground">{student.studentId}</p>
        </div>
        <Button variant="outline" onClick={refresh}>
          Refresh history
        </Button>
      </div>
      <StatGroup>
        <StatCard
          label="Advisor"
          value={
            student.advisor?.fullName ??
            (student.advisorStatus === 'unassigned' ? 'Not assigned' : 'Not available')
          }
        />
        <StatCard label="Major" value={MAJOR_LABELS[student.major] ?? 'Not recorded'} />
        <StatCard label="GPA" value={student.gpa ?? 'Not recorded'} />
        <StatCard label="Completed hours" value={student.completedHours ?? 'Not recorded'} />
        <StatCard label="Current semester" value={student.currentSemester ?? 'Not recorded'} />
      </StatGroup>
      {issues.length > 0 && (
        <div
          role="note"
          className="rounded-lg border bg-warning p-4 text-sm text-warning-foreground"
        >
          <p className="font-medium">Academic data notes</p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {issues.map((issue) => (
              <li key={issue}>{issue}</li>
            ))}
          </ul>
        </div>
      )}
      <section aria-labelledby="completed-heading" className="space-y-4">
        <h3 id="completed-heading" className="font-display text-xl font-semibold">
          Completed courses ({completed.length})
        </h3>
        <p className="text-sm text-muted-foreground">
          Passed courses, with their recorded attempts and grades.
        </p>
        <DataTable
          columns={[...courseColumns, termColumn, gradeColumn]}
          data={completed}
          searchPlaceholder="Search completed courses"
          emptyState={{
            title: 'No completed courses',
            description: 'No passed courses have been recorded.',
          }}
        />
      </section>
      <section aria-labelledby="current-heading" className="space-y-4">
        <h3 id="current-heading" className="font-display text-xl font-semibold">
          Current courses ({current.length}){currentTerm && ` · ${currentTerm}`}
        </h3>
        <p className="text-sm text-muted-foreground">
          Courses marked as current in the academic record.
        </p>
        <DataTable
          columns={currentCourseColumns}
          data={current}
          searchPlaceholder="Search current courses"
          emptyState={{
            title: 'No current courses',
            description: 'No courses are currently marked as in progress.',
          }}
        />
      </section>
      <section aria-labelledby="remaining-heading" className="space-y-4">
        <h3 id="remaining-heading" className="font-display text-xl font-semibold">
          Remaining courses ({remaining.length})
        </h3>
        <p className="text-sm text-muted-foreground">
          Your major’s courses excluding passed and current courses. Semesters 9 and 10 each have
          Elective I and Elective II.
        </p>
        {result.curriculumAvailable ? (
          <DataTable
            columns={remainingColumns}
            data={remaining}
            searchPlaceholder="Search remaining courses"
            emptyState={{
              title: 'No remaining courses',
              description:
                'Every course and elective slot in this study plan is completed or in progress.',
            }}
          />
        ) : (
          <EmptyState
            title="Study plan unavailable"
            description="A CSEN or DMET major is needed to determine remaining courses."
          />
        )}
        {remaining.some((row) => row.kind === 'electiveSlot') && (
          <details className="rounded-lg border bg-card p-4">
            <summary className="cursor-pointer font-medium">View elective options</summary>
            <div className="mt-4 space-y-4">
              <p className="text-sm text-muted-foreground">
                Each slot is one elective choice, with at most two slots per semester. The chosen
                course determines its prerequisites and offering season. These are catalogue
                options; availability to register is checked separately.
              </p>
              <DataTable
                columns={remainingColumns}
                data={electiveOptions}
                searchPlaceholder="Search elective options"
                emptyState={{
                  title: 'No elective options recorded',
                  description: 'The elective slots remain in the study plan.',
                }}
              />
            </div>
          </details>
        )}
        {otherAttempts.length > 0 && (
          <details className="rounded-lg border bg-card p-4">
            <summary className="cursor-pointer font-medium">Other recorded attempts</summary>
            <div className="mt-4 space-y-4">
              <p className="text-sm text-muted-foreground">
                These attempts are not attached to a remaining required course. Failed elective
                attempts do not fill an elective slot.
              </p>
              <DataTable
                columns={[...courseColumns, attemptsColumn]}
                data={otherAttempts}
                searchPlaceholder="Search other attempts"
              />
            </div>
          </details>
        )}
      </section>
    </div>
  )
}
