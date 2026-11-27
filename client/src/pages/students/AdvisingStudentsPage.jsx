import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import DataTable from '@/components/DataTable'
import StudentId from '@/components/StudentId'
import PageHeader from '@/components/PageHeader'
import StatusBadge from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import {
  ACADEMIC_STANDING,
  ACADEMIC_STANDING_LABELS,
  ADVISING_REASON_LABELS,
  ADVISING_REASONS,
  ADVISING_WORKFLOW_STATUS,
  ADVISING_WORKFLOW_STATUS_LABELS,
  ACCOUNT_STATUS,
  ACCOUNT_STATUS_LABELS,
  MAJOR_LABELS,
  MAJORS,
} from '@/constants'
import { useAuth } from '@/context/auth-context'
import api, { getErrorMessage } from '@/lib/api'

const SEMESTER_OPTIONS = Array.from({ length: 10 }, (_, index) => ({
  value: String(index + 1),
  label: `Semester ${index + 1}`,
}))

// Owner: Abdelrahman (reqs 50–53). The page intentionally owns only the
// advisor's student list and reuses the shared table and status components.
// Req 52: kinds of request still waiting for a student (from the students API).
const PENDING_REQUEST_LABELS = {
  slotChange: 'Slot change',
  extraHours: 'Extra hours',
  mandatoryRemoval: 'Mandatory-course removal',
  exitExam: 'Exit exam',
  paymentChoice: 'Payment choice',
}

export default function AdvisingStudentsPage() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const [students, setStudents] = useState([])
  const [loading, setLoading] = useState(true)
  const [scope, setScope] = useState('mine')

  const loadStudents = useCallback(async () => {
    setLoading(true)
    try {
      const { data } = await api.get('/students/advising')
      setStudents(data)
    } catch (error) {
      toast.error(getErrorMessage(error))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    // The request synchronizes this page with the API; the hook updates loading/data asynchronously.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadStudents()
  }, [loadStudents])

  const userId = user?._id
  const advisorOptions = useMemo(() => {
    const options = new Map()
    if (userId) options.set(userId, 'My assigned students')
    for (const student of students) {
      if (student.assignedAdvisor && student.assignedAdvisor._id !== userId) {
        options.set(student.assignedAdvisor._id, student.assignedAdvisor.fullName)
      }
    }
    return [...options].map(([value, label]) => ({ value, label }))
  }, [students, userId])

  const myStudents = students.filter((student) => student.assignedAdvisor?._id === userId)
  const visibleStudents = scope === 'mine' ? myStudents : students

  const columns = useMemo(
    () => [
      {
        accessorKey: 'studentId',
        header: 'Student ID',
        cell: ({ getValue }) => <StudentId studentId={getValue()} />,
      },
      {
        // Name and GUC email, so the search box finds either (reqs 7, 51); the name
        // comes first, so sorting still goes by name. An inactive account gets a tag.
        id: 'fullName',
        accessorFn: (student) => `${student.fullName} ${student.email}`,
        header: 'Student',
        cell: ({ row }) => (
          <div className="flex min-w-44 flex-col">
            <span className="flex flex-wrap items-center gap-1.5">
              <span className="font-medium">{row.original.fullName}</span>
              {row.original.academicStanding === ACADEMIC_STANDING.PROBATION && (
                <StatusBadge status={ACADEMIC_STANDING.PROBATION} />
              )}
              {row.original.accountStatus === ACCOUNT_STATUS.INACTIVE && (
                <StatusBadge status={ACCOUNT_STATUS.INACTIVE} />
              )}
            </span>
            <span className="text-xs text-muted-foreground">{row.original.email}</span>
          </div>
        ),
      },
      {
        accessorKey: 'major',
        header: 'Major',
        cell: ({ getValue }) => MAJOR_LABELS[getValue()] ?? getValue(),
      },
      { accessorKey: 'currentSemester', header: 'Semester' },
      // Hidden: a Probation tag shows it, and the filter and search still use it.
      { accessorKey: 'academicStanding', header: 'Academic standing' },
      {
        id: 'assignedAdvisor',
        accessorFn: (student) => student.assignedAdvisor?._id ?? 'unassigned',
        header: 'Advisor',
        cell: ({ row }) => row.original.assignedAdvisor?.fullName ?? 'Unassigned',
      },
      {
        accessorKey: 'advisingReasons',
        header: 'Advising reason',
        cell: ({ getValue }) => {
          const reasons = getValue() ?? []
          return reasons.length
            ? reasons.map((reason) => ADVISING_REASON_LABELS[reason] ?? reason).join(', ')
            : '—'
        },
      },
      {
        accessorKey: 'status',
        header: 'Workflow status',
        cell: ({ getValue }) => <StatusBadge status={getValue()} />,
      },
      {
        accessorKey: 'blockingStep',
        header: 'Blocking step',
        cell: ({ getValue }) => getValue() ?? 'None',
      },
      {
        accessorKey: 'pendingRequestTypes',
        header: 'Pending requests',
        enableSorting: false,
        cell: ({ getValue }) =>
          getValue()?.length
            ? getValue()
                .map((type) => PENDING_REQUEST_LABELS[type] ?? type)
                .join(', ')
            : 'None',
      },
      // Hidden: the Inactive tag shows it, and the Account filter still uses it.
      { accessorKey: 'accountStatus', header: 'Account' },
    ],
    [],
  )

  // Advisor, workflow status and pending requests stay visible; the rest sit behind
  // More filters.
  const filters = [
    {
      column: 'assignedAdvisor',
      label: 'Advisor',
      options: advisorOptions,
    },
    {
      column: 'status',
      label: 'Workflow status',
      options: Object.values(ADVISING_WORKFLOW_STATUS).map((value) => ({
        value,
        label: ADVISING_WORKFLOW_STATUS_LABELS[value],
      })),
    },
    {
      column: 'pendingRequestTypes',
      label: 'Pending request',
      options: Object.entries(PENDING_REQUEST_LABELS).map(([value, label]) => ({ value, label })),
    },
    {
      column: 'major',
      label: 'Major',
      more: true,
      options: Object.values(MAJORS).map((value) => ({ value, label: MAJOR_LABELS[value] })),
    },
    { column: 'currentSemester', label: 'Semester', options: SEMESTER_OPTIONS, more: true },
    {
      column: 'academicStanding',
      label: 'Academic standing',
      more: true,
      options: Object.values(ACADEMIC_STANDING).map((value) => ({
        value,
        label: ACADEMIC_STANDING_LABELS[value],
      })),
    },
    {
      column: 'advisingReasons',
      label: 'Advising reason',
      more: true,
      options: Object.values(ADVISING_REASONS).map((value) => ({
        value,
        label: ADVISING_REASON_LABELS[value],
      })),
    },
    {
      column: 'accountStatus',
      label: 'Account status',
      more: true,
      options: Object.values(ACCOUNT_STATUS).map((value) => ({
        value,
        label: ACCOUNT_STATUS_LABELS[value],
      })),
    },
  ]

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title="Advising students"
        meta={`${myStudents.length} assigned to me · ${students.length} total advising students`}
      />
      <div className="flex flex-wrap gap-2" role="group" aria-label="Student list scope">
        <Button
          variant={scope === 'mine' ? 'default' : 'outline'}
          aria-pressed={scope === 'mine'}
          onClick={() => setScope('mine')}
        >
          My students ({myStudents.length})
        </Button>
        <Button
          variant={scope === 'all' ? 'default' : 'outline'}
          aria-pressed={scope === 'all'}
          onClick={() => setScope('all')}
        >
          All advising students ({students.length})
        </Button>
      </div>
      <DataTable
        key={`${userId}:${scope}`}
        columns={columns}
        data={visibleStudents}
        loading={loading}
        filters={
          scope === 'mine'
            ? filters.filter((filter) => filter.column !== 'assignedAdvisor')
            : filters
        }
        hiddenColumns={['studentId', 'accountStatus', 'academicStanding']}
        searchPlaceholder="Search by ID, name or email"
        onRowClick={(student) => navigate(`/students/${student._id}`)}
        initialSorting={[{ id: 'fullName', desc: false }]}
        emptyState={{
          title: scope === 'mine' ? 'No students assigned to you' : 'No advising students found',
          description:
            scope === 'mine'
              ? 'Choose All advising students to view students assigned to other advisors.'
              : 'Advising students will appear here once they are added.',
        }}
      />
    </div>
  )
}
