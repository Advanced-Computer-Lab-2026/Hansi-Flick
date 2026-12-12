import PageHeader from '@/components/PageHeader'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useAuth } from '@/context/auth-context'
// MS3 Recovery (Mohy)
import { useSearchParams } from 'react-router'
import StudentRecoveryPlan from './StudentRecoveryPlan'
const RECOVERY_TAB = 'recovery-plan'
// End MS3 Recovery (Mohy)
import AcademicHistory from './AcademicHistory'
import Transcript from './Transcript'
// MS3 What-if (Mohy)
import WhatIfPlanner from './WhatIfPlanner'
// End MS3 What-if (Mohy)

// Owner: Mohy (reqs 54–56). Server resolves "me" to the authenticated student.
export default function AcademicRecordPage() {
  const { user } = useAuth()
  // MS3 Recovery (Mohy): notifications open ?tab=recovery-plan
  const [searchParams] = useSearchParams()
  const tab = searchParams.get('tab') === RECOVERY_TAB ? RECOVERY_TAB : 'history'
  // End MS3 Recovery (Mohy)
  return (
    <div className="space-y-8">
      <PageHeader
        title="Academic record"
        breadcrumbs={[{ label: 'My schedule', to: '/my-schedule' }]}
      />
      <Tabs key={tab} defaultValue={tab}>
        <TabsList
          aria-label="Academic record"
          className="h-auto max-w-full flex-wrap justify-start gap-y-3 group-data-horizontal/tabs:h-auto [&>*]:h-8"
        >
          <TabsTrigger value="history">Academic history</TabsTrigger>
          <TabsTrigger value="transcript">Transcript</TabsTrigger>
          {/* MS3 Recovery (Mohy) */}
          <TabsTrigger value={RECOVERY_TAB}>Recovery plan</TabsTrigger>
          {/* End MS3 Recovery (Mohy) */}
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
        {/* MS3 Recovery (Mohy) */}
        <TabsContent value={RECOVERY_TAB} className="pt-5">
          <StudentRecoveryPlan key={user._id} studentId={user._id} />
        </TabsContent>
        {/* End MS3 Recovery (Mohy) */}
        {/* MS3 What-if (Mohy): the server checks it is the student themself */}
        <TabsContent value="what-if" className="pt-5">
          <WhatIfPlanner key={user._id} studentId={user._id} />
        </TabsContent>
        {/* End MS3 What-if (Mohy) */}
      </Tabs>
    </div>
  )
}
