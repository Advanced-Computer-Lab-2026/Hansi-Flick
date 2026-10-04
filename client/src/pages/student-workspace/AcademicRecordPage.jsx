import PageHeader from '@/components/PageHeader'
import { useAuth } from '@/context/auth-context'
import Transcript from './Transcript'

// Owner: Mohy (req 55). Server resolves "me" to the authenticated student.
export default function AcademicRecordPage() {
  const { user } = useAuth()
  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title="Academic record"
        breadcrumbs={[{ label: 'My schedule', to: '/my-schedule' }]}
      />
      <Transcript key={user._id} studentId="me" />
    </div>
  )
}
