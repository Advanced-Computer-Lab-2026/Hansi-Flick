import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import ConfirmDialog from '@/components/ConfirmDialog'
import DataTable from '@/components/DataTable'
import PageHeader from '@/components/PageHeader'
import StatusBadge from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import {
  ACADEMIC_STANDING_LABELS,
  ACADEMIC_STANDING,
  ACCOUNT_STATUS,
  ACCOUNT_STATUS_LABELS,
  MAJOR_LABELS,
  MAJORS,
  ROLE_LABELS,
  STUDENT_TYPES,
  STUDENT_TYPE_LABELS,
  WORKFLOW_STATUS_LABELS,
  NORMAL_WORKFLOW_STATUS,
  ADVISING_WORKFLOW_STATUS,
  ROLES,
} from '@/constants'
import { useAuth } from '@/context/auth-context'
import api, { getErrorMessage } from '@/lib/api'

const SEMESTER_OPTIONS = Array.from({ length: 10 }, (_, index) => ({
  value: String(index + 1),
  label: `Semester ${index + 1}`,
}))

const WORKFLOW_OPTIONS = Object.entries({
  ...NORMAL_WORKFLOW_STATUS,
  ...ADVISING_WORKFLOW_STATUS,
}).map(([key, value]) => ({ value, label: WORKFLOW_STATUS_LABELS[value] ?? key }))

const NO_BLOCKING_STEP = 'none'

// Owner: Abdelrahman (reqs 6–10). The page intentionally owns only the students
// module; shared layout and table components are used unchanged.
export default function StudentsPage() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const [students, setStudents] = useState([])
  const [loading, setLoading] = useState(true)
  const [selectedStudent, setSelectedStudent] = useState(null)

  const loadStudents = useCallback(async () => {
    setLoading(true)
    try {
      const { data } = await api.get('/students')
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

  const openAccountDialog = useCallback((student) => {
    setSelectedStudent(student)
  }, [])

  const updateAccountStatus = async () => {
    const nextStatus =
      selectedStudent.accountStatus === ACCOUNT_STATUS.ACTIVE
        ? ACCOUNT_STATUS.INACTIVE
        : ACCOUNT_STATUS.ACTIVE
    const { data } = await api.patch(`/students/${selectedStudent._id}/account-status`, {
      accountStatus: nextStatus,
    })
    setStudents((current) => current.map((item) => (item._id === data._id ? data : item)))
    setSelectedStudent(null)
  }

  const advisorOptions = useMemo(() => {
    const options = new Map([['unassigned', 'Unassigned']])
    for (const student of students) {
      if (student.assignedAdvisor) {
        options.set(student.assignedAdvisor._id, student.assignedAdvisor.fullName)
      }
    }
    return [...options].map(([value, label]) => ({ value, label }))
  }, [students])

  // Req 8: the blocking steps the listed students actually have, plus "None".
  const blockingStepOptions = useMemo(() => {
    const steps = [...new Set(students.map((student) => student.blockingStep).filter(Boolean))]
    return [
      { value: NO_BLOCKING_STEP, label: 'None' },
      ...steps.sort().map((step) => ({ value: step, label: step })),
    ]
  }, [students])

  const columns = useMemo(
    () => [
      // Hidden columns: the search box and filters still use them, and the
      // student's page shows them.
      { accessorKey: 'studentId', header: 'Student ID' },
      { accessorKey: 'studentType', header: 'Type' },
      { accessorKey: 'accountStatus', header: 'Account' },
      {
        // Name and GUC email, so the search box finds either (reqs 7, 51); the name
        // comes first, so sorting still goes by name. Tags mark the exceptions:
        // advising students and inactive accounts.
        id: 'fullName',
        accessorFn: (student) => `${student.fullName} ${student.email}`,
        header: 'Student',
        cell: ({ row }) => (
          <div className="flex min-w-44 flex-col">
            <span className="flex flex-wrap items-center gap-1.5">
              <span className="font-medium">{row.original.fullName}</span>
              {row.original.studentType === STUDENT_TYPES.ADVISING && (
                <StatusBadge label={STUDENT_TYPE_LABELS[STUDENT_TYPES.ADVISING]} tone="info" />
              )}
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
        accessorKey: 'status',
        header: 'Workflow status',
        cell: ({ getValue }) => <StatusBadge status={getValue()} />,
      },
      {
        id: 'blockingStep',
        accessorFn: (student) => student.blockingStep ?? NO_BLOCKING_STEP,
        header: 'Blocking step',
        cell: ({ row }) => row.original.blockingStep ?? 'None',
      },
      ...(user?.role === ROLES.ADMINISTRATOR
        ? [
            {
              id: 'accountAction',
              header: 'Action',
              enableSorting: false,
              cell: ({ row }) => {
                const student = row.original
                const active = student.accountStatus === ACCOUNT_STATUS.ACTIVE
                return (
                  <Button
                    variant={active ? 'outline' : 'default'}
                    size="sm"
                    onClick={(event) => {
                      event.stopPropagation()
                      openAccountDialog(student)
                    }}
                  >
                    {active ? 'Deactivate' : 'Activate'}
                  </Button>
                )
              },
            },
          ]
        : []),
    ],
    [openAccountDialog, user?.role],
  )

  const filters = [
    {
      column: 'studentType',
      label: 'Student type',
      options: Object.values(STUDENT_TYPES).map((value) => ({
        value,
        label: STUDENT_TYPE_LABELS[value],
      })),
    },
    {
      column: 'assignedAdvisor',
      label: 'Advisor',
      options: advisorOptions,
    },
    { column: 'status', label: 'Workflow status', options: WORKFLOW_OPTIONS },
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
    { column: 'blockingStep', label: 'Blocking step', options: blockingStepOptions, more: true },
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
        title="Students"
        meta={`${students.length} students · ${ROLE_LABELS[user?.role] ?? 'Staff view'}`}
      />
      <DataTable
        columns={columns}
        data={students}
        loading={loading}
        filters={filters}
        hiddenColumns={['studentId', 'studentType', 'accountStatus', 'academicStanding']}
        searchPlaceholder="Search by ID, name or email"
        onRowClick={(student) => navigate(`/students/${student._id}`)}
        initialSorting={[{ id: 'fullName', desc: false }]}
        emptyState={{
          title: 'No students found',
          description: 'Run npm run seed to add the evaluation students.',
        }}
      />
      <ConfirmDialog
        open={Boolean(selectedStudent)}
        onOpenChange={(open) => !open && setSelectedStudent(null)}
        title={`${selectedStudent?.accountStatus === ACCOUNT_STATUS.ACTIVE ? 'Deactivate' : 'Activate'} ${selectedStudent?.fullName ?? 'student'}?`}
        description={
          selectedStudent?.accountStatus === ACCOUNT_STATUS.ACTIVE
            ? 'The student will no longer be able to log in. Academic, scheduling and audit history will remain.'
            : 'The student will be allowed to log in again. Existing academic, scheduling and audit history will remain.'
        }
        confirmLabel={
          selectedStudent?.accountStatus === ACCOUNT_STATUS.ACTIVE
            ? 'Deactivate account'
            : 'Activate account'
        }
        destructive={selectedStudent?.accountStatus === ACCOUNT_STATUS.ACTIVE}
        successMessage="Account status updated"
        onConfirm={updateAccountStatus}
      />
    </div>
  )
}
