import { ROLES } from '@/constants'
import { useAuth } from '@/context/auth-context'
import AdvisorAppointments from './AdvisorAppointments'
import StudentAppointments from './StudentAppointments'

// Owner: Goda (Sprint 3, feature 3). Advising appointments: the Advisor's view or the
// advising student's view, on one address.
export default function AppointmentsPage() {
  const { user } = useAuth()
  return user?.role === ROLES.ADVISOR ? <AdvisorAppointments /> : <StudentAppointments />
}
