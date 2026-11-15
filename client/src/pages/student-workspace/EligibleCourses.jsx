import { useEffect, useId, useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, Search } from 'lucide-react'
import { toast } from 'sonner'
import EmptyState from '@/components/EmptyState'
import StatusBadge from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { COURSE_TYPE_LABELS } from '@/constants'
import api, { getErrorMessage } from '@/lib/api'

// Owner: Mohy (req 70). The other courses (not the mandatory ones, req 63) an advising
// student can take in the selected term. Read-only: every rule is the server's; this
// view only shows its answer. Req 71 (Layal) adds courses from this list.

const hoursText = (hours) => `${hours} hour${hours === 1 ? '' : 's'}`

const matches = (course, search) => {
  if (!search) return true
  const text = `${course.code} ${course.name ?? ''}`.toLowerCase()
  return text.includes(search)
}

function Stat({ label, children }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium break-words">{children}</dd>
    </div>
  )
}

// Remount when the student or term changes so another student's list never shows.
export default function EligibleCourses({ studentId, termId }) {
  return <Eligible key={`${studentId}:${termId}`} studentId={studentId} termId={termId} />
}

function Eligible({ studentId, termId }) {
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [reload, setReload] = useState(0)
  const [search, setSearch] = useState('')
  const [showExcluded, setShowExcluded] = useState(false)
  const searchId = useId()
  const excludedId = useId()

  useEffect(() => {
    const controller = new AbortController()
    api
      .get(`/students/${studentId}/eligible-courses`, {
        params: termId ? { term: termId } : undefined,
        signal: controller.signal,
      })
      .then(({ data }) => {
        if (!controller.signal.aborted) setResult(data)
      })
      .catch((error) => {
        if (controller.signal.aborted) return
        const message = getErrorMessage(error, 'Could not load the eligible courses')
        setError(message)
        toast.error(message)
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [studentId, termId, reload])

  const query = search.trim().toLowerCase()
  const courses = useMemo(
    () => (result?.courses ?? []).filter((course) => matches(course, query)),
    [result, query],
  )
  const excluded = useMemo(
    () => (result?.excluded ?? []).filter((course) => matches(course, query)),
    [result, query],
  )

  if (loading && !result) {
    return (
      <div role="status" aria-label="Loading eligible courses" className="space-y-3">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-48 w-full" />
      </div>
    )
  }

  if (error) {
    return (
      <div role="alert">
        <EmptyState
          title="Could not load the eligible courses"
          description={error}
          action={
            <Button
              variant="outline"
              onClick={() => {
                setError('')
                setLoading(true)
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

  const { allowance, usedMandatory, usedOther, remaining, message } = result
  const total = result.courses.length

  return (
    <section
      aria-label="Other eligible courses"
      className="space-y-5 rounded-xl border bg-card p-5"
    >
      <div className="min-w-0 space-y-1">
        <h2 className="font-display text-lg">Other eligible courses</h2>
        <p className="text-sm text-muted-foreground">
          Courses this student can take this term besides the mandatory ones. Completed courses,
          courses with prerequisites not passed and courses not offered this term are left out.
        </p>
      </div>

      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
        {allowance == null ? (
          <div className="col-span-2 sm:col-span-4">
            <Stat label="Credit-hour allowance">
              {result.allowanceNote ?? 'Not defined for this semester'}
            </Stat>
          </div>
        ) : (
          <>
            <Stat label="Allowance">{hoursText(allowance)}</Stat>
            <Stat label="Used by mandatory">{hoursText(usedMandatory)}</Stat>
            <Stat label="Used by other">{hoursText(usedOther)}</Stat>
            <Stat label="Remaining">{hoursText(remaining)}</Stat>
          </>
        )}
      </dl>

      {message ? (
        <EmptyState
          title={message}
          description="Eligible courses follow the student's major study plan. Declare a major to see them."
        />
      ) : (
        <>
          <div className="relative max-w-sm">
            <label htmlFor={searchId} className="sr-only">
              Search courses by code or name
            </label>
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              id={searchId}
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search by code or name"
              className="pl-9"
            />
          </div>

          {courses.length === 0 ? (
            <EmptyState
              title={
                total === 0
                  ? 'No other eligible courses for this term'
                  : 'No courses match your search'
              }
              description={
                total === 0
                  ? 'See the courses that are not eligible below for the reasons.'
                  : 'Try another code or name.'
              }
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Code</TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead className="text-right">Credit hours</TableHead>
                  <TableHead className="text-right">Semester</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Prerequisites</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {courses.map((course) => (
                  <TableRow key={String(course.courseId)}>
                    <TableCell className="font-mono font-medium">{course.code}</TableCell>
                    <TableCell className="min-w-48 whitespace-normal">{course.name}</TableCell>
                    <TableCell className="text-right font-mono">{course.creditHours}</TableCell>
                    <TableCell className="text-right font-mono">
                      {course.curriculumSemester ?? '—'}
                    </TableCell>
                    <TableCell>
                      {COURSE_TYPE_LABELS[course.courseType] ?? course.courseType}
                    </TableCell>
                    <TableCell className="font-mono whitespace-normal">
                      {course.prerequisites.length ? course.prerequisites.join(', ') : 'None'}
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1.5">
                        {course.inDraft && <StatusBadge label="In draft" tone="info" />}
                        {course.fitsRemaining === false && (
                          <StatusBadge label="Exceeds remaining hours" tone="warning" />
                        )}
                        {!course.inDraft && course.fitsRemaining !== false && (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}

          {result.excluded.length > 0 && (
            <div className="space-y-3">
              <Button
                variant="ghost"
                className="-ml-3"
                aria-expanded={showExcluded}
                aria-controls={excludedId}
                onClick={() => setShowExcluded((value) => !value)}
              >
                {showExcluded ? (
                  <ChevronDown aria-hidden="true" />
                ) : (
                  <ChevronRight aria-hidden="true" />
                )}
                Not eligible ({excluded.length})
              </Button>
              {showExcluded && (
                <div id={excludedId}>
                  {excluded.length === 0 ? (
                    <p className="text-sm text-muted-foreground">No courses match your search.</p>
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Code</TableHead>
                          <TableHead>Name</TableHead>
                          <TableHead className="text-right">Semester</TableHead>
                          <TableHead>Reason</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {excluded.map((course) => (
                          <TableRow key={String(course.courseId)}>
                            <TableCell className="align-top font-mono font-medium">
                              {course.code}
                            </TableCell>
                            <TableCell className="min-w-48 align-top whitespace-normal">
                              {course.name}
                            </TableCell>
                            <TableCell className="text-right align-top font-mono">
                              {course.curriculumSemester ?? '—'}
                            </TableCell>
                            <TableCell className="min-w-56 align-top whitespace-normal">
                              <p>{course.reason}</p>
                              {course.allReasons.length > 1 && (
                                <p className="text-xs text-muted-foreground">
                                  Also:{' '}
                                  {course.allReasons
                                    .slice(1)
                                    .map((entry) => entry.reason)
                                    .join('; ')}
                                </p>
                              )}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </section>
  )
}
