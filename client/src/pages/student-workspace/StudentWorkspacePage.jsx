import StudentId from '@/components/StudentId'
import { useEffect, useState } from 'react'
import { useParams } from 'react-router'
import { toast } from 'sonner'
import DataTable from '@/components/DataTable'
import EmptyState from '@/components/EmptyState'
import PageHeader from '@/components/PageHeader'
import StatusBadge from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  COURSE_RECORD_STATUS,
  COURSE_RECORD_STATUS_LABELS,
  ROLES,
  SEASON_LABELS,
} from '@/constants'
import { useAuth } from '@/context/auth-context'
import api, { getErrorMessage } from '@/lib/api'
import StudentScheduleView from '@/pages/schedules/StudentScheduleView'
import AcademicHistory from './AcademicHistory'
// Req 59 (Mohy): start
import AdvisingDetails from './AdvisingDetails'
// Req 59 (Mohy): end
// Req 60 (Mohy): start
import BachelorProject from './BachelorProject'
// Req 60 (Mohy): end
// Req 62 (Mohy)
import DraftSchedule from './DraftSchedule'
// End Req 62 (Mohy)
// Req 64 (Mohy)
import MandatoryRemovalRequests from './MandatoryRemovalRequests'
// End Req 64 (Mohy)
// MS3 Recovery (Mohy)
import { useSearchParams } from 'react-router'
import RecoveryPlan from './RecoveryPlan'
const RECOVERY_TAB = 'recovery-plan'
// End MS3 Recovery (Mohy)
import SchedulingPreferences from './SchedulingPreferences'
import StudentDetailsCard from './StudentDetailsCard'
import Transcript from './Transcript'
// MS3 What-if (Mohy)
import WhatIfPlanner from './WhatIfPlanner'
// End MS3 What-if (Mohy)

const columns = [
  {
    accessorKey: 'course.code',
    header: 'Course code',
    cell: ({ getValue }) => <span className="font-mono">{getValue()}</span>,
  },
  { accessorKey: 'course.name', header: 'Course name' },
  { accessorKey: 'course.creditHours', header: 'Credit hours' },
  {
    accessorKey: 'reasons',
    header: 'Reason',
    cell: ({ getValue }) => (
      <div className="flex flex-wrap gap-2">
        {getValue().map((status) => (
          <StatusBadge key={status} status={status} />
        ))}
      </div>
    ),
  },
  {
    id: 'attempts',
    header: 'Academic record',
    enableSorting: false,
    accessorFn: ({ attempts }) =>
      attempts
        .map(
          (attempt) =>
            `${attempt.academicYear} ${SEASON_LABELS[attempt.season]} ${COURSE_RECORD_STATUS_LABELS[attempt.status]}`,
        )
        .join(', '),
    cell: ({ row }) => (
      <ul className="space-y-1">
        {row.original.attempts.map((attempt) => (
          <li key={attempt._id}>
            {attempt.academicYear} · {SEASON_LABELS[attempt.season]} ·{' '}
            {COURSE_RECORD_STATUS_LABELS[attempt.status]}
            {attempt.grade != null && ` (${attempt.grade.toFixed(1)})`}
          </li>
        ))}
      </ul>
    ),
  },
]

// Owner: Mohy. Academic history (req 54), advising preferences (req 58), candidates (req 61) and transcripts (reqs 55–56), with Goda's schedule view (req 31).
export default function StudentWorkspacePage() {
  const { id } = useParams()
  const { user } = useAuth()
  // Remount on navigation/role changes so another student's data is never displayed.
  return <StudentWorkspace key={`${id}:${user.role}`} id={id} role={user.role} />
}

function StudentWorkspace({ id, role }) {
  const allowed = [ROLES.ADVISOR, ROLES.COORDINATOR, ROLES.ADMINISTRATOR].includes(role)
  const [student, setStudent] = useState(null)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const canViewAdvisingTabs =
    [ROLES.ADVISOR, ROLES.COORDINATOR].includes(role) && student?.role === ROLES.ADVISING_STUDENT
  // The Coordinator can also open a normal student's transcript (product manager's request).
  const canViewTranscript =
    canViewAdvisingTabs || (role === ROLES.COORDINATOR && student?.role === ROLES.NORMAL_STUDENT)
  // Req 59 (Mohy): start
  // Separate from canViewAdvisingTabs: Administrators get this tab and no other advising tab.
  const canViewAdvisingDetails = allowed && student?.role === ROLES.ADVISING_STUDENT
  // Req 59 (Mohy): end
  // Req 62 (Mohy): only Advisor and Coordinator, even if canViewAdvisingTabs widens later,
  // so the Administrator never opens a tab whose GET returns 403.
  const canViewDraftSchedule =
    canViewAdvisingTabs && [ROLES.ADVISOR, ROLES.COORDINATOR].includes(role)
  // Bumped after a draft is created so the details card refetches its workflow status.
  const [summaryVersion, setSummaryVersion] = useState(0)
  const refreshSummary = () => setSummaryVersion((value) => value + 1)
  // End Req 62 (Mohy)
  // MS3 Recovery (Mohy): Advisors (advising students) and Coordinators (read-only, from
  // the Recovery plans dashboard); links open ?tab=recovery-plan
  const canViewRecoveryPlan =
    (canViewAdvisingTabs && role === ROLES.ADVISOR) ||
    (role === ROLES.COORDINATOR && Boolean(student))
  const [searchParams] = useSearchParams()
  const initialTab =
    searchParams.get('tab') === RECOVERY_TAB && canViewRecoveryPlan ? RECOVERY_TAB : 'schedule'
  // End MS3 Recovery (Mohy)
  // MS3 What-if (Mohy): Advisor or Coordinator, for the same students as the transcript.
  // Only the assigned Advisor or a Coordinator gets results (the server says why otherwise).
  const canViewWhatIf = canViewTranscript && [ROLES.ADVISOR, ROLES.COORDINATOR].includes(role)
  // End MS3 What-if (Mohy)

  useEffect(() => {
    if (!allowed) return
    const controller = new AbortController()
    api
      .get(`/students/${id}/workspace`, { signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) setStudent(data.student)
      })
      .catch((error) => {
        if (controller.signal.aborted) return
        const message = getErrorMessage(error, 'Could not load student workspace')
        setError(message)
        toast.error(message)
      })
    return () => controller.abort()
  }, [id, allowed, reload])

  const retry = () => {
    setError('')
    setReload((value) => value + 1)
  }

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title={student?.fullName ?? 'Student workspace'}
        breadcrumbs={
          role === ROLES.ADVISOR
            ? [{ label: 'Advising students', to: '/advising-students' }]
            : [{ label: 'Students', to: '/students' }]
        }
        meta={student && <StudentId studentId={student.studentId} />}
      />
      {!allowed ? (
        <EmptyState
          title="Access restricted"
          description="The student workspace is available to Advisors, Coordinators and Administrators."
        />
      ) : error ? (
        <div role="alert">
          <EmptyState
            title="Could not load workspace"
            description={error}
            action={
              <Button variant="outline" onClick={retry}>
                Try again
              </Button>
            }
          />
        </div>
      ) : !student ? (
        <Skeleton className="h-40 w-full" />
      ) : role === ROLES.ADVISOR && student.role !== ROLES.ADVISING_STUDENT ? (
        <EmptyState
          title="Access restricted"
          description="Advisors can view advising students’ schedules only."
        />
      ) : (
        <>
          {/* Req 62 (Mohy): remount to refetch the workflow after a create */}
          <StudentDetailsCard key={summaryVersion} studentId={id} />
          {/* End Req 62 (Mohy) */}
          <Tabs key={initialTab} defaultValue={initialTab} className="min-w-0">
            {/* MS3 Recovery (Mohy): one row that scrolls sideways, at any width */}
            <TabsList
              aria-label="Student workspace"
              className="h-auto w-full max-w-full flex-nowrap justify-start overflow-x-auto pb-2 group-data-horizontal/tabs:h-auto"
            >
              <TabsTrigger value="schedule">Schedule</TabsTrigger>
              {/* Req 59 (Mohy): start */}
              {canViewAdvisingDetails && (
                <TabsTrigger value="advising-details">Advising details</TabsTrigger>
              )}
              {/* Req 59 (Mohy): end */}
              {canViewAdvisingTabs && (
                <>
                  <TabsTrigger value="history">Academic history</TabsTrigger>
                  <TabsTrigger value="preferences">Preferences</TabsTrigger>
                  <TabsTrigger value="mandatory-courses">Mandatory-course candidates</TabsTrigger>
                  {/* Req 60 (Mohy): start */}
                  <TabsTrigger value="bachelor-project">Bachelor project</TabsTrigger>
                  {/* Req 60 (Mohy): end */}
                  {/* Req 64 (Mohy): only Advisors request removals */}
                  {role === ROLES.ADVISOR && (
                    <TabsTrigger value="removal-requests">Removal requests</TabsTrigger>
                  )}
                  {/* End Req 64 (Mohy) */}
                </>
              )}
              {canViewTranscript && <TabsTrigger value="transcript">Transcript</TabsTrigger>}
              {/* Req 62 (Mohy) */}
              {canViewDraftSchedule && (
                <TabsTrigger value="draft-schedule">Draft schedule</TabsTrigger>
              )}
              {/* End Req 62 (Mohy) */}
              {/* MS3 Recovery (Mohy) */}
              {canViewRecoveryPlan && <TabsTrigger value={RECOVERY_TAB}>Recovery plan</TabsTrigger>}
              {/* End MS3 Recovery (Mohy) */}
              {/* MS3 What-if (Mohy) */}
              {canViewWhatIf && <TabsTrigger value="what-if">What-if</TabsTrigger>}
              {/* End MS3 What-if (Mohy) */}
            </TabsList>
            <TabsContent value="schedule" className="pt-5">
              <StudentScheduleView studentId={id} />
            </TabsContent>
            {/* Req 59 (Mohy): start */}
            {canViewAdvisingDetails && (
              <TabsContent value="advising-details" className="pt-5">
                <AdvisingDetails studentId={id} />
              </TabsContent>
            )}
            {/* Req 59 (Mohy): end */}
            {canViewAdvisingTabs && (
              <>
                <TabsContent value="history" className="pt-5">
                  <AcademicHistory studentId={id} />
                </TabsContent>
                <TabsContent value="preferences" className="pt-5">
                  <SchedulingPreferences studentId={id} />
                </TabsContent>
                <TabsContent value="mandatory-courses" className="pt-5">
                  <MandatoryCourses id={id} />
                </TabsContent>
                {/* Req 60 (Mohy): start */}
                <TabsContent value="bachelor-project" className="pt-5">
                  <BachelorProject studentId={id} />
                </TabsContent>
                {/* Req 60 (Mohy): end */}
                {/* Req 64 (Mohy) */}
                {role === ROLES.ADVISOR && (
                  <TabsContent value="removal-requests" className="pt-5">
                    <MandatoryRemovalRequests studentId={id} />
                  </TabsContent>
                )}
                {/* End Req 64 (Mohy) */}
              </>
            )}
            {canViewTranscript && (
              <TabsContent value="transcript" className="pt-5">
                <Transcript studentId={id} />
              </TabsContent>
            )}
            {/* Req 62 (Mohy) */}
            {canViewDraftSchedule && (
              <TabsContent value="draft-schedule" className="pt-5">
                <DraftSchedule studentId={id} onCreated={refreshSummary} />
              </TabsContent>
            )}
            {/* End Req 62 (Mohy) */}
            {/* MS3 Recovery (Mohy) */}
            {canViewRecoveryPlan && (
              <TabsContent value={RECOVERY_TAB} className="pt-5">
                <RecoveryPlan studentId={id} />
              </TabsContent>
            )}
            {/* End MS3 Recovery (Mohy) */}
            {/* MS3 What-if (Mohy) */}
            {canViewWhatIf && (
              <TabsContent value="what-if" className="pt-5">
                <WhatIfPlanner studentId={id} />
              </TabsContent>
            )}
            {/* End MS3 What-if (Mohy) */}
          </Tabs>
        </>
      )}
    </div>
  )
}

function MandatoryCourses({ id }) {
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    api
      .get(`/students/${id}/mandatory-course-candidates`, { signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return
        setResult(data)
        if (reload > 0) toast.success('Mandatory-course candidates refreshed')
      })
      .catch((error) => {
        if (controller.signal.aborted) return
        const message = getErrorMessage(error, 'Could not load mandatory-course candidates')
        setError(message)
        toast.error(message)
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [id, reload])

  const refresh = () => {
    setLoading(true)
    setError('')
    setResult(null)
    setReload((value) => value + 1)
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Failed and unattended courses are mandatory unless an approved removal applies. Courses
          with a passing academic record are excluded.
          {/* Req 69 (Mohy) */} Courses with an approved removal for the current term are excluded
          too.{/* End Req 69 (Mohy) */}
        </p>
        <Button variant="outline" disabled={loading} onClick={refresh}>
          Refresh
        </Button>
      </div>
      {/* Req 69 (Mohy): the server now excludes approved removals, so no warning. */}
      {error ? (
        <div role="alert">
          <EmptyState
            title="Could not load candidates"
            description={error}
            action={
              <Button variant="outline" onClick={refresh}>
                Try again
              </Button>
            }
          />
        </div>
      ) : (
        <DataTable
          columns={columns}
          data={result?.candidates ?? []}
          loading={loading}
          searchPlaceholder="Search courses or academic records"
          filters={[
            {
              column: 'reasons',
              label: 'Reasons',
              options: [COURSE_RECORD_STATUS.FAILED, COURSE_RECORD_STATUS.UNATTENDED].map(
                (value) => ({ value, label: COURSE_RECORD_STATUS_LABELS[value] }),
              ),
            },
          ]}
          emptyState={{
            title: 'No mandatory-course candidates',
            description:
              'No unresolved failed or unattended courses were found in this student’s academic records.',
          }}
        />
      )}
    </div>
  )
}
