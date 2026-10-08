import PageHeader from '@/components/PageHeader'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useAuth } from '@/context/auth-context'
import AcademicHistory from './AcademicHistory'

// Owner: Mohy. Req 54; transcript features remain on their own branch.
export default function AcademicRecordPage() {
  const { user } = useAuth()
  return (
    <div className="space-y-8">
      <PageHeader
        title="Academic record"
        breadcrumbs={[{ label: 'My schedule', to: '/my-schedule' }]}
      />
      <Tabs defaultValue="history">
        <TabsList aria-label="Academic record">
          <TabsTrigger value="history">Academic history</TabsTrigger>
        </TabsList>
        <TabsContent value="history" className="pt-5">
          <AcademicHistory key={user._id} studentId="me" />
        </TabsContent>
      </Tabs>
    </div>
  )
}
