import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import StatusBadge from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import {
  ACADEMIC_STANDING,
  ACADEMIC_STANDING_LABELS,
  ADVISING_WORKFLOW_STATUS_LABELS,
  RECOVERY_PLAN_STATUS_LABELS,
} from '@/constants'
import api from '@/lib/api'
import { setMeetingReturn } from '@/lib/meeting-return'
import {
  STATUS_TONES,
  formatGpa,
  openPlans,
  planTitle,
  termLabel,
} from '@/pages/student-workspace/recovery-plan-format'

// The pages an Advisor may open during any meeting, the same for every topic.
const pagesFor = (id) => [
  { label: 'Student workspace', to: `/students/${id}` },
  { label: 'Academic history', to: `/students/${id}?tab=history` },
  { label: 'Schedule builder', to: `/students/${id}/schedule-builder` },
  { label: 'Recovery plan', to: `/students/${id}?tab=recovery-plan` },
  { label: 'Extra-hours requests', to: '/extra-hours-requests' },
  { label: 'Graduation plans', to: '/graduation-plans' },
]

function Item({ label, children }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  )
}

// Owner: Layal (MS3 Appointments). A small dashboard for the Advisor during a meeting:
// the student's GPA, semester, standing, schedule status and open recovery plans, and
// buttons to the pages an Advisor may need (the same for every topic). Only built from existing endpoints.
//   <MeetingGlance studentId={appointment.student._id} appointmentId={appointment._id} />
export default function MeetingGlance({ studentId, appointmentId }) {
  const [student, setStudent] = useState(null)
  const [plans, setPlans] = useState([])
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!studentId) return
    const controller = new AbortController()
    const { signal } = controller
    api
      .get(`/students/${studentId}`, { signal })
      .then(({ data }) => !signal.aborted && setStudent(data))
      .catch(() => !signal.aborted && setFailed(true))
    // Only the assigned Advisor can read plans; anyone else just sees none.
    api
      .get(`/students/${studentId}/recovery-plans`, { signal })
      .then(({ data }) => !signal.aborted && setPlans(openPlans(data)))
      .catch(() => {})
    return () => controller.abort()
  }, [studentId])

  if (!studentId || failed) return null
  const pages = pagesFor(studentId)

  return (
    <section className="flex flex-col gap-4 rounded-xl border bg-card p-5">
      <h2 className="font-display text-lg font-semibold">Student at a glance</h2>
      {!student ? (
        <Skeleton className="h-20 w-full" />
      ) : (
        <dl className="grid grid-cols-2 gap-4">
          <Item label="GPA">
            <span className="font-mono">{formatGpa(student.gpa)}</span>
          </Item>
          <Item label="Semester">{student.currentSemester ?? '—'}</Item>
          <Item label="Standing">
            <StatusBadge
              label={ACADEMIC_STANDING_LABELS[student.academicStanding] ?? '—'}
              tone={
                student.academicStanding === ACADEMIC_STANDING.PROBATION ? 'warning' : 'success'
              }
            />
          </Item>
          <Item label="Schedule">
            <StatusBadge
              status={student.status}
              label={ADVISING_WORKFLOW_STATUS_LABELS[student.status] ?? student.status}
            />
          </Item>
          {plans.map((plan) => (
            <Item key={plan._id} label={`Recovery plan · ${termLabel(plan.term)}`}>
              <span className="flex flex-wrap items-center gap-2">
                {planTitle(plan)}
                <StatusBadge
                  label={RECOVERY_PLAN_STATUS_LABELS[plan.status] ?? plan.status}
                  tone={STATUS_TONES[plan.status]}
                />
              </span>
            </Item>
          ))}
        </dl>
      )}
      <div className="flex flex-col gap-2">
        <p className="text-xs text-muted-foreground">Go to</p>
        <div className="flex flex-col gap-2">
          {pages.map((page) => (
            <Button key={page.label} variant="outline" className="justify-start" asChild>
              <Link
                to={page.to}
                // Lets every page offer "Back to meeting" (ReturnToMeeting).
                onClick={() =>
                  setMeetingReturn({
                    to: `/appointments?appointment=${appointmentId}`,
                    label: student?.fullName ?? '',
                  })
                }
              >
                {page.label}
              </Link>
            </Button>
          ))}
        </div>
      </div>
    </section>
  )
}
