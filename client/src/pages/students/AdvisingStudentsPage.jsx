import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import DataTable from '@/components/DataTable'
import StudentId from '@/components/StudentId'
import PageHeader from '@/components/PageHeader'
import StatusBadge from '@/components/StatusBadge'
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

const formatDate = (value) => {
  if (!value) return '—'
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value))
}

// Owner: Abdelrahman (reqs 50–53). The page intentionally owns only the
// advisor's student list and reuses the shared table and status components.
export default function AdvisingStudentsPage() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const [students, setStudents] = useState([])
  const [loading, setLoading] = useState(true)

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
      if (student.assignedAdvisor) {
        options.set(student.assignedAdvisor._id, student.assignedAdvisor.fullName)
      }
    }
    return [...options].map(([value, label]) => ({ value, label }))
  }, [students, userId])

  const columns = useMemo(
    () => [
      {
        accessorKey: 'studentId',
        header: 'Student ID',
        cell: ({ getValue }) => <StudentId studentId={getValue()} />,
      },
      {
        // Name and GUC email, so the search box finds either (reqs 7, 51); the name
        // comes first, so sorting still goes by name.
        id: 'fullName',
        accessorFn: (student) => `${student.fullName} ${student.email}`,
        header: 'Student',
        cell: ({ row }) => (
          <div className="flex min-w-44 flex-col">
            <span className="font-medium">{row.original.fullName}</span>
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
      {
        accessorKey: 'academicStanding',
        header: 'Academic standing',
        cell: ({ getValue }) => <StatusBadge status={getValue()} />,
      },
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
        accessorKey: 'accountStatus',
        header: 'Account',
        cell: ({ getValue }) => <StatusBadge status={getValue()} />,
      },
      {
        accessorKey: 'updatedAt',
        header: 'Last update',
        cell: ({ getValue }) => <span className="whitespace-nowrap">{formatDate(getValue())}</span>,
      },
    ],
    [],
  )

  const filters = [
    {
      column: 'assignedAdvisor',
      label: 'Advisor',
      options: advisorOptions,
    },
    {
      column: 'major',
      label: 'Major',
      options: Object.values(MAJORS).map((value) => ({ value, label: MAJOR_LABELS[value] })),
    },
    { column: 'currentSemester', label: 'Semester', options: SEMESTER_OPTIONS },
    {
      column: 'academicStanding',
      label: 'Academic standing',
      options: Object.values(ACADEMIC_STANDING).map((value) => ({
        value,
        label: ACADEMIC_STANDING_LABELS[value],
      })),
    },
    {
      column: 'advisingReasons',
      label: 'Advising reason',
      options: Object.values(ADVISING_REASONS).map((value) => ({
        value,
        label: ADVISING_REASON_LABELS[value],
      })),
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
      column: 'accountStatus',
      label: 'Account status',
      options: Object.values(ACCOUNT_STATUS).map((value) => ({
        value,
        label: ACCOUNT_STATUS_LABELS[value],
      })),
    },
  ]

  return (
    <div className="flex flex-col gap-8">
      <PageHeader title="Advising students" meta={`${students.length} assigned students`} />
      <DataTable
        columns={columns}
        data={students}
        loading={loading}
        filters={filters}
        searchPlaceholder="Search by ID, name or email"
        onRowClick={(student) => navigate(`/students/${student._id}`)}
        initialSorting={[{ id: 'fullName', desc: false }]}
        emptyState={{
          title: 'No advising students found',
          description: 'Students assigned to you will appear here after the seed data is loaded.',
        }}
      />
    </div>
  )
}
