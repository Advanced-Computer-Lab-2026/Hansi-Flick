import { useEffect, useState } from 'react'
import { useParams } from 'react-router'
import { toast } from 'sonner'
import EmptyState from '@/components/EmptyState'
import PageHeader from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ROLES } from '@/constants'
import { useAuth } from '@/context/auth-context'
import api, { getErrorMessage } from '@/lib/api'
import Transcript from './Transcript'

// Owner: Mohy. Requirement 55: transcripts for advising students.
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
  const canViewTranscript =
    [ROLES.ADVISOR, ROLES.COORDINATOR].includes(role) && student?.role === ROLES.ADVISING_STUDENT

  useEffect(() => {
    if (!allowed) return
    const controller = new AbortController()
    api
      .get(`/students/${id}`, { signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) setStudent(data)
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
        meta={student && <span className="font-mono">{student.studentId}</span>}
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
      ) : !canViewTranscript ? (
        <EmptyState
          title="Transcript unavailable"
          description="Transcripts are available to Advisors and Coordinators for advising students."
        />
      ) : (
        <Tabs defaultValue="transcript">
          <TabsList aria-label="Student workspace">
            <TabsTrigger value="transcript">Transcript</TabsTrigger>
          </TabsList>
          <TabsContent value="transcript" className="pt-5">
            <Transcript studentId={id} />
          </TabsContent>
        </Tabs>
      )}
    </div>
  )
}
