import { ROLES } from '@/constants'
import { useAuth } from '@/context/auth-context'
import CoordinatorMakeUps from './CoordinatorMakeUps'
import StudentMakeUps from './StudentMakeUps'

// Owner: Layal (Sprint 3, feature 2). Make-up sessions: the Coordinator plans, books
// and cancels them; students see the ones for the groups in their schedule.
export default function MakeUpSessionsPage() {
  const { user } = useAuth()
  return user?.role === ROLES.COORDINATOR ? <CoordinatorMakeUps /> : <StudentMakeUps />
}
