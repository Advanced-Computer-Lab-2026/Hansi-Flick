import {
  Bell,
  BookOpen,
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  CalendarRange,
  CalendarSync,
  ClipboardList,
  GraduationCap,
  History,
  LifeBuoy,
  Layers,
  ListChecks,
  ListOrdered,
  Receipt,
  Repeat,
  ScrollText,
  SlidersHorizontal,
  UserCog,
  UserRound,
  Users,
  Wallet,
} from 'lucide-react'
import { ELECTIVE_SEMESTERS, ROLES } from '@/constants'
import GraduationPlansPage from '@/pages/graduation-plans/GraduationPlansPage'
import MandatoryRemovalRequestsPage from '@/pages/mandatory-removal/MandatoryRemovalRequestsPage'
import RecoveryPlansDashboardPage from '@/pages/recovery-plans/RecoveryPlansDashboardPage'
import ExitExamsPage from '@/pages/exit-exams/ExitExamsPage'
import AdvisorsPage from '@/pages/advisors/AdvisorsPage'
import AppointmentsPage from '@/pages/appointments/AppointmentsPage'
import CataloguePage from '@/pages/catalogue/CataloguePage'
import ElectivesPage from '@/pages/electives/ElectivesPage'
import NotificationsPage from '@/pages/notifications/NotificationsPage'
import OfferingDetailsPage from '@/pages/offerings/OfferingDetailsPage'
import OfferingsPage from '@/pages/offerings/OfferingsPage'
import PaymentsPage from '@/pages/extra-hours-payments/PaymentsPage'
import ExtraHoursRequestsPage from '@/pages/extra-hours/ExtraHoursRequestsPage'
import ProfilePage from '@/pages/profile/ProfilePage'
import ScheduleBuilderPage from '@/pages/schedule-builder/ScheduleBuilderPage'
import ScheduleBuilderStudentsPage from '@/pages/schedule-builder/ScheduleBuilderStudentsPage'
import MySchedulePage from '@/pages/schedules/MySchedulePage'
import MakeUpSessionsPage from '@/pages/make-up-sessions/MakeUpSessionsPage'
import MySlotChangeRequestsPage from '@/pages/my-slot-change-requests/MySlotChangeRequestsPage'
import ScheduleSwapPage from '@/pages/schedules/ScheduleSwapPage'
import PreferencesPage from '@/pages/student-self/PreferencesPage'
import WalletPage from '@/pages/student-self/WalletPage'
import AcademicRecordPage from '@/pages/student-workspace/AcademicRecordPage'
import StudentWorkspacePage from '@/pages/student-workspace/StudentWorkspacePage'
import AdvisingStudentsPage from '@/pages/students/AdvisingStudentsPage'
import StudentsPage from '@/pages/students/StudentsPage'
import SlotChangeRequestsPage from '@/pages/slot-change-requests/SlotChangeRequestsPage'
import PendingWorkPage from '@/pages/pending-work/PendingWorkPage'
import ActivityHistoryPage from '@/pages/activity-history/ActivityHistoryPage'
import ScheduleTemplatesPage from '@/pages/templates/ScheduleTemplatesPage'
import FinancialRecordsPage from '@/pages/financials/FinancialRecordsPage'
import FinancialRecordDetailsPage from '@/pages/financials/FinancialRecordDetailsPage'
import SlotChangeReviewPage from '@/pages/slot-change-review/SlotChangeReviewPage'
import SlotAssignmentPage from '@/pages/slot-assignment/SlotAssignmentPage'
import CalendarSyncPage from '@/pages/calendar-sync/CalendarSyncPage'
import TermsPage from '@/pages/terms/TermsPage'

const { NORMAL_STUDENT, ADVISING_STUDENT, ADVISOR, COORDINATOR, ADMINISTRATOR } = ROLES
const ALL_ROLES = Object.values(ROLES)
const STAFF = [COORDINATOR, ADMINISTRATOR]

// Every logged-in page (the sitemap). The router, sidebar and Ctrl+K palette are
// all built from this list, so a page is added in one place.
//   nav: false    -> routed but not in the sidebar (detail pages)
//   sprint: 2     -> in the sidebar config but hidden, no route yet
//   activeOn: [...] -> other pages that highlight this sidebar entry instead of the
//                      one their address starts with (e.g. a student's builder)
export const PAGES = [
  // Students
  {
    path: '/my-schedule',
    title: 'My schedule',
    icon: CalendarDays,
    roles: [NORMAL_STUDENT, ADVISING_STUDENT],
    element: MySchedulePage,
  },
  {
    path: '/calendar-sync',
    title: 'Calendar sync',
    icon: CalendarSync,
    roles: [NORMAL_STUDENT, ADVISING_STUDENT],
    element: CalendarSyncPage,
  },
  {
    path: '/schedule-swap',
    title: 'Schedule swap',
    icon: Repeat,
    roles: [NORMAL_STUDENT],
    element: ScheduleSwapPage,
  },
  {
    path: '/my-slot-change-requests',
    title: 'My slot-change requests',
    icon: Repeat,
    roles: [ADVISING_STUDENT],
    element: MySlotChangeRequestsPage,
  },
  {
    path: '/electives',
    title: 'Electives',
    icon: ListOrdered,
    roles: [NORMAL_STUDENT],
    // Only students in semesters 9-10 choose electives; others don't see the link.
    showFor: (user) => ELECTIVE_SEMESTERS.includes(user.currentSemester),
    element: ElectivesPage,
  },
  {
    path: '/academic-record',
    title: 'Academic record',
    icon: ScrollText,
    roles: [ADVISING_STUDENT],
    element: AcademicRecordPage,
  },
  {
    path: '/preferences',
    title: 'Preferences',
    icon: SlidersHorizontal,
    roles: [ADVISING_STUDENT],
    element: PreferencesPage,
  },
  {
    path: '/wallet',
    title: 'Wallet',
    icon: Wallet,
    roles: [ADVISING_STUDENT],
    element: WalletPage,
  },
  {
    path: '/payments',
    title: 'Payments',
    icon: Receipt,
    roles: [ADVISING_STUDENT],
    element: PaymentsPage,
  },
  {
    path: '/graduation-plan',
    title: 'Graduation plan',
    icon: GraduationCap,
    roles: [ADVISING_STUDENT],
    element: GraduationPlansPage,
  },

  // Staff
  {
    path: '/advising-students',
    title: 'Advising students',
    icon: Users,
    roles: [ADVISOR],
    element: AdvisingStudentsPage,
  },
  // Sprint 3: students see it after their own pages, advisors after their student list.
  {
    path: '/appointments',
    title: 'Advising appointments',
    icon: CalendarClock,
    roles: [ADVISING_STUDENT, ADVISOR],
    element: AppointmentsPage,
  },
  { path: '/students', title: 'Students', icon: Users, roles: STAFF, element: StudentsPage },
  // Sprint 3: the Coordinator plans make-up sessions; students see their groups' ones.
  // Right after Students in the Coordinator's sidebar.
  {
    path: '/make-up-sessions',
    title: 'Make-up sessions',
    icon: CalendarPlus,
    roles: [NORMAL_STUDENT, ADVISING_STUDENT, COORDINATOR],
    element: MakeUpSessionsPage,
  },
  {
    path: '/schedule-builder',
    title: 'Schedule builder',
    icon: CalendarDays,
    roles: [ADVISOR, COORDINATOR],
    activeOn: ['/students/:id/schedule-builder', '/students/:id/slot-assignment'],
    element: ScheduleBuilderStudentsPage,
  },
  {
    path: '/students/:id/schedule-builder',
    title: 'Schedule builder',
    roles: [ADVISOR, COORDINATOR],
    nav: false,
    element: ScheduleBuilderPage,
  },
  {
    path: '/students/:id',
    title: 'Student Workspace',
    roles: [ADVISOR, ...STAFF],
    nav: false,
    element: StudentWorkspacePage,
  },
  {
    path: '/students/:id/slot-assignment',
    title: 'Slot assignment',
    roles: [ADVISOR, COORDINATOR],
    nav: false,
    element: SlotAssignmentPage,
  },
  {
    path: '/advisors',
    title: 'Advisors',
    icon: UserCog,
    roles: [COORDINATOR],
    element: AdvisorsPage,
  },
  {
    path: '/schedule-templates',
    title: 'Schedule templates',
    icon: Layers,
    roles: [COORDINATOR],
    element: ScheduleTemplatesPage,
  },
  {
    path: '/slot-change-requests',
    title: 'Slot-change requests',
    icon: Repeat,
    roles: [ADVISOR, COORDINATOR],
    element: SlotChangeRequestsPage,
  },
  {
    path: '/slot-change-requests/:id',
    title: 'Slot-change request',
    roles: [ADVISOR, COORDINATOR],
    nav: false,
    element: SlotChangeReviewPage,
  },
  {
    path: '/requests',
    title: 'Requests',
    icon: ListChecks,
    roles: [COORDINATOR],
    element: PendingWorkPage,
  },
  {
    path: '/mandatory-removal-requests',
    title: 'Mandatory-course removals',
    icon: ClipboardList,
    roles: [COORDINATOR],
    element: MandatoryRemovalRequestsPage,
  },
  {
    path: '/recovery-plans',
    title: 'Recovery plans',
    icon: LifeBuoy,
    roles: [COORDINATOR],
    element: RecoveryPlansDashboardPage,
  },
  {
    path: '/graduation-plans',
    title: 'Graduation plans',
    icon: GraduationCap,
    roles: [ADVISOR, COORDINATOR],
    element: GraduationPlansPage,
  },
  {
    path: '/extra-hours-requests',
    title: 'Extra-hours requests',
    icon: ClipboardList,
    roles: [ADVISOR, COORDINATOR],
    element: ExtraHoursRequestsPage,
  },
  {
    path: '/terms',
    title: 'Academic terms',
    icon: CalendarRange,
    roles: [ADMINISTRATOR],
    element: TermsPage,
  },
  {
    path: '/courses',
    title: 'Course catalogue',
    icon: BookOpen,
    roles: [ADMINISTRATOR],
    element: CataloguePage,
  },
  {
    path: '/course-offerings',
    title: 'Course offerings',
    icon: ClipboardList,
    roles: [ADMINISTRATOR],
    element: OfferingsPage,
  },
  {
    path: '/course-offerings/:id',
    title: 'Offering details',
    roles: [ADMINISTRATOR],
    nav: false,
    element: OfferingDetailsPage,
  },
  {
    path: '/financial-records',
    title: 'Financial records',
    icon: Receipt,
    roles: STAFF,
    element: FinancialRecordsPage,
  },
  {
    path: '/financial-records/:id',
    title: 'Financial record details',
    roles: STAFF,
    nav: false,
    element: FinancialRecordDetailsPage,
  },
  {
    path: '/activity-history',
    title: 'Activity history',
    icon: History,
    roles: [COORDINATOR, ADMINISTRATOR],
    element: ActivityHistoryPage,
  },

  {
    path: '/graduation-plans/:id',
    title: 'Graduation plan',
    roles: [ADVISOR, COORDINATOR],
    nav: false,
    element: GraduationPlansPage,
  },
  {
    path: '/graduation-plan/:id',
    title: 'Accepted graduation plan',
    roles: [ADVISING_STUDENT],
    nav: false,
    element: GraduationPlansPage,
  },
  {
    path: '/exit-exams',
    title: 'Exit-exam requests',
    icon: GraduationCap,
    roles: [ADVISOR, COORDINATOR, ADVISING_STUDENT],
    element: ExitExamsPage,
  },

  // Everyone. Not in the sidebar: opened from the bell and the account menu.
  {
    path: '/notifications',
    title: 'Notifications',
    icon: Bell,
    roles: ALL_ROLES,
    nav: false,
    element: NotificationsPage,
  },
  {
    path: '/profile',
    title: 'Profile',
    icon: UserRound,
    roles: ALL_ROLES,
    nav: false,
    element: ProfilePage,
  },
]

// Built pages only (Sprint 2 entries have no element yet).
export const ROUTED_PAGES = PAGES.filter((page) => page.element)

// A removed advisor (req 12) keeps their login as GUC staff but loses the advisor
// pages: they only get the pages every role has (notifications, profile).
const isRemovedAdvisor = (user) => user?.role === ADVISOR && user.inAdvisingSystem === false

// Whether this user may open a page meant for `roles`.
export const canOpenPage = (roles, user) =>
  isRemovedAdvisor(user)
    ? ALL_ROLES.every((role) => roles.includes(role))
    : roles.includes(user?.role)

// Sidebar and palette entries for the logged-in user.
export const navPagesFor = (user) =>
  ROUTED_PAGES.filter(
    (page) => page.nav !== false && canOpenPage(page.roles, user) && (page.showFor?.(user) ?? true),
  )

// Where each role lands after logging in.
export const HOME_BY_ROLE = {
  [NORMAL_STUDENT]: '/my-schedule',
  [ADVISING_STUDENT]: '/my-schedule',
  [ADVISOR]: '/advising-students',
  [COORDINATOR]: '/students',
  [ADMINISTRATOR]: '/students',
}

// Where this user lands: their role's home, or their profile once removed from
// the advising system.
export const homeFor = (user) => (isRemovedAdvisor(user) ? '/profile' : HOME_BY_ROLE[user?.role])
