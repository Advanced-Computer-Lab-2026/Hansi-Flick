import { useParams } from 'react-router'
import EmptyState from '@/components/EmptyState'
import PageHeader from '@/components/PageHeader'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ROLES } from '@/constants'
import { useAuth } from '@/context/auth-context'
import AcademicHistory from './AcademicHistory'

// Owner: Mohy. Req 54 has narrower access than the shared workspace route.
export default function StudentWorkspacePage() {
  const { id } = useParams()
  const { user } = useAuth()
  const allowed = [ROLES.ADVISOR, ROLES.COORDINATOR].includes(user.role)
  return (
    <div className="space-y-8">
      <PageHeader
        title="Student workspace"
        breadcrumbs={
          user.role === ROLES.ADVISOR
            ? [{ label: 'Advising students', to: '/advising-students' }]
            : [{ label: 'Students', to: '/students' }]
        }
      />
      {allowed ? (
        <Tabs defaultValue="history">
          <TabsList aria-label="Student workspace">
            <TabsTrigger value="history">Academic history</TabsTrigger>
          </TabsList>
          <TabsContent value="history" className="pt-5">
            <AcademicHistory key={`${id}:${user._id}`} studentId={id} />
          </TabsContent>
        </Tabs>
      ) : (
        <EmptyState
          title="Academic history access restricted"
          description="Only Advisors and Coordinators can view another advising student’s academic history."
        />
      )}
    </div>
  )
}
