import StudentId from '@/components/StudentId'
import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { toast } from 'sonner'
import EmptyState from '@/components/EmptyState'
import PageHeader from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ROLES } from '@/constants'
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

// Owner: Mohy. Academic history (req 54), advising preferences (req 58), transcripts (reqs 55–56), with Goda's schedule view (req 31).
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
  // End Req 62 (Mohy)
  // MS3 Recovery (Mohy): Advisors (advising students) and Coordinators (read-only, from
  // the Recovery plans dashboard); links open ?tab=recovery-plan
  const canViewRecoveryPlan =
    (canViewAdvisingTabs && role === ROLES.ADVISOR) ||
    (role === ROLES.COORDINATOR && Boolean(student))
  const [searchParams] = useSearchParams()
  // ?tab=history (from an appointment's "Student at a glance") opens Academic history.
  const initialTab =
    searchParams.get('tab') === RECOVERY_TAB && canViewRecoveryPlan
      ? RECOVERY_TAB
      : searchParams.get('tab') === 'history' && canViewAdvisingTabs
        ? 'history'
        : 'schedule'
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
        actions={
          canViewDraftSchedule && (
            // Draft, mandatory courses (req 62, 63) and course choice all live in the builder.
            <Button asChild>
              <Link to={`/students/${id}/schedule-builder`}>Open schedule builder</Link>
            </Button>
          )
        }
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
          <StudentDetailsCard studentId={id} />
          <Tabs key={initialTab} defaultValue={initialTab} className="min-w-0">
            {/* Tabs wrap onto a second line when they don't fit, so none are hidden */}
            <TabsList
              aria-label="Student workspace"
              className="h-auto w-full max-w-full flex-wrap justify-start gap-y-3 pb-2 group-data-horizontal/tabs:h-auto [&>*]:h-8"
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
            {/* MS3 Recovery (Mohy) */}
            {canViewRecoveryPlan && (
              <TabsContent value={RECOVERY_TAB} className="pt-5">
                <RecoveryPlan studentId={id} />
              </TabsContent>
            )}
            {/* MS3 What-if (Mohy) */}
            {canViewWhatIf && (
              <TabsContent value="what-if" className="pt-5">
                <WhatIfPlanner studentId={id} />
              </TabsContent>
            )}
            {/* End MS3 What-if (Mohy) */}
            {/* End MS3 Recovery (Mohy) */}
          </Tabs>
        </>
      )}
    </div>
  )
}
