import PageHeader from '@/components/PageHeader'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useAuth } from '@/context/auth-context'
import AcademicHistory from './AcademicHistory'
import Transcript from './Transcript'
// MS3 What-if (Mohy)
import WhatIfPlanner from './WhatIfPlanner'
// End MS3 What-if (Mohy)

// Owner: Mohy (reqs 54–56). Server resolves "me" to the authenticated student.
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
          <TabsTrigger value="transcript">Transcript</TabsTrigger>
          {/* MS3 What-if (Mohy) */}
          <TabsTrigger value="what-if">What-if</TabsTrigger>
          {/* End MS3 What-if (Mohy) */}
        </TabsList>
        <TabsContent value="history" className="pt-5">
          <AcademicHistory key={user._id} studentId="me" />
        </TabsContent>
        <TabsContent value="transcript" className="pt-5">
          <Transcript key={user._id} studentId="me" />
        </TabsContent>
        {/* MS3 What-if (Mohy): the server checks it is the student themself */}
        <TabsContent value="what-if" className="pt-5">
          <WhatIfPlanner key={user._id} studentId={user._id} />
        </TabsContent>
        {/* End MS3 What-if (Mohy) */}
      </Tabs>
    </div>
  )
}
