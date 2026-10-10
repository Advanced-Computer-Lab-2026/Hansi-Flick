import { useEffect, useState } from 'react'
import StatusBadge from '@/components/StatusBadge'
import { Skeleton } from '@/components/ui/skeleton'
import {
  ACADEMIC_STANDING_LABELS,
  MAJOR_LABELS,
  STUDENT_TYPES,
  STUDENT_TYPE_LABELS,
} from '@/constants'
import api, { getErrorMessage } from '@/lib/api'

const formatUpdate = (value) =>
  value
    ? new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(
        new Date(value),
      )
    : '—'

function Field({ label, children }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium break-words">{children ?? '—'}</dd>
    </div>
  )
}

// Reqs 9 and 53: the student's details when opened from the student lists, from
// the directory endpoint (GET /api/students/:id).
export default function StudentDetailsCard({ studentId }) {
  const [student, setStudent] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    api
      .get(`/students/${studentId}`, { signal: controller.signal })
      .then(({ data }) => setStudent(data))
      .catch((err) => {
        if (!controller.signal.aborted) setError(getErrorMessage(err, 'Could not load details'))
      })
    return () => controller.abort()
  }, [studentId])

  if (error) {
    return (
      <p role="alert" className="text-sm text-destructive">
        {error}
      </p>
    )
  }
  if (!student) return <Skeleton className="h-36 w-full" />

  return (
    <section aria-label="Student details" className="rounded-xl border bg-card p-5">
      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3 lg:grid-cols-5">
        <Field label="GUC email">
          <span className="font-mono text-xs">{student.email}</span>
        </Field>
        <Field label="Student type">{STUDENT_TYPE_LABELS[student.studentType]}</Field>
        <Field label="Major">{MAJOR_LABELS[student.major] ?? student.major}</Field>
        <Field label="Current semester">{student.currentSemester}</Field>
        <Field label="Academic standing">
          {ACADEMIC_STANDING_LABELS[student.academicStanding] ?? student.academicStanding}
        </Field>
        {student.studentType === STUDENT_TYPES.ADVISING && (
          <Field label="Assigned advisor">
            {student.assignedAdvisor?.fullName ?? 'Not assigned'}
          </Field>
        )}
        <Field label="Workflow status">
          <StatusBadge status={student.status} />
        </Field>
        <Field label="Blocking step">{student.blockingStep ?? 'None'}</Field>
        <Field label="Account">
          <StatusBadge status={student.accountStatus} />
        </Field>
        <Field label="Last update">{formatUpdate(student.updatedAt)}</Field>
      </dl>
    </section>
  )
}
