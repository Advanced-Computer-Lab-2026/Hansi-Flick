import { useEffect, useMemo, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'
import ConfirmDialog from '@/components/ConfirmDialog'
import DataTable from '@/components/DataTable'
import FormDialog from '@/components/form/FormDialog'
import FormField from '@/components/form/FormField'
import PageHeader from '@/components/PageHeader'
import StatusBadge from '@/components/StatusBadge'
import StudentId from '@/components/StudentId'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { ACCOUNT_STATUS, ACCOUNT_STATUS_LABELS } from '@/constants'
import api, { getErrorMessage } from '@/lib/api'

const advisorSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email('Enter a valid email address')
    .refine((value) => value.endsWith('@guc.edu.eg'), 'Use a GUC staff email address'),
})

const assignmentSchema = z.object({
  studentId: z.string().min(1, 'Select an advising student'),
  advisorId: z.string().min(1, 'Select an advisor'),
})

const EMPTY_ADVISOR = { email: '' }
const EMPTY_ASSIGNMENT = { studentId: '', advisorId: '' }

export default function AdvisorsPage() {
  const [advisors, setAdvisors] = useState([])
  const [students, setStudents] = useState([])
  const [loading, setLoading] = useState(true)
  const [addOpen, setAddOpen] = useState(false)
  const [assignmentOpen, setAssignmentOpen] = useState(false)
  const [removeAdvisor, setRemoveAdvisor] = useState(null)

  const loadData = async () => {
    setLoading(true)
    try {
      const [advisorResponse, studentResponse] = await Promise.all([
        api.get('/advisors'),
        api.get('/advisors/students'),
      ])
      setAdvisors(advisorResponse.data ?? [])
      setStudents(studentResponse.data ?? [])
    } catch (error) {
      toast.error(getErrorMessage(error, 'Could not load advisor data'))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadData()
  }, [])

  // Only advisors in the advising system with an active account can be assigned.
  const assignableAdvisors = useMemo(
    () =>
      advisors.filter(
        (advisor) => advisor.inAdvisingSystem && advisor.accountStatus === ACCOUNT_STATUS.ACTIVE,
      ),
    [advisors],
  )
  const inSystemCount = advisors.filter((advisor) => advisor.inAdvisingSystem).length

  const columns = useMemo(
    () => [
      {
        // Tags mark the exceptions: removed from advising, inactive account.
        accessorKey: 'fullName',
        header: 'Advisor',
        cell: ({ row }) => (
          <span className="flex flex-wrap items-center gap-1.5">
            <span className="font-medium">{row.original.fullName}</span>
            {!row.original.inAdvisingSystem && (
              <StatusBadge label="Removed from advising" tone="neutral" />
            )}
            {row.original.accountStatus === ACCOUNT_STATUS.INACTIVE && (
              <StatusBadge status={ACCOUNT_STATUS.INACTIVE} />
            )}
          </span>
        ),
      },
      {
        accessorKey: 'email',
        header: 'GUC email',
        cell: ({ getValue }) => <span className="font-mono text-xs">{getValue()}</span>,
      },
      // Hidden: shown as tags, still used by the filters and search.
      {
        id: 'advisingStatus',
        accessorFn: (advisor) => (advisor.inAdvisingSystem ? 'in' : 'removed'),
        header: 'Advising system',
      },
      { accessorKey: 'accountStatus', header: 'Account' },
      { accessorKey: 'assignedStudentCount', header: 'Assigned students' },
      {
        id: 'actions',
        header: 'Actions',
        enableSorting: false,
        cell: ({ row }) => (
          <Button
            variant="destructive"
            size="sm"
            disabled={!row.original.inAdvisingSystem}
            onClick={(event) => {
              event.stopPropagation()
              setRemoveAdvisor(row.original)
            }}
          >
            Remove
          </Button>
        ),
      },
    ],
    [],
  )

  const unassignedStudents = students.filter((student) => !student.assignedAdvisor)

  return (
    <>
      <PageHeader
        title="Advisors"
        meta={
          <>
            <span>{inSystemCount} advisors in the advising system</span>
            <span>Coordinator controls</span>
          </>
        }
        actions={
          <>
            <Button variant="outline" onClick={() => setAssignmentOpen(true)}>
              Assign advisor
            </Button>
            <Button onClick={() => setAddOpen(true)}>Add advisor</Button>
          </>
        }
      />

      <DataTable
        columns={columns}
        data={advisors}
        loading={loading}
        hiddenColumns={['advisingStatus', 'accountStatus']}
        searchPlaceholder="Search by advisor name or email"
        filters={[
          {
            column: 'advisingStatus',
            label: 'Advising system',
            options: [
              { value: 'in', label: 'In advising system' },
              { value: 'removed', label: 'Removed' },
            ],
          },
          {
            column: 'accountStatus',
            label: 'Account status',
            options: Object.values(ACCOUNT_STATUS).map((value) => ({
              value,
              label: ACCOUNT_STATUS_LABELS[value],
            })),
          },
        ]}
        emptyState={{
          title: 'No advisors found',
          description: 'Add a GUC advisor by email to start managing the advising roster.',
        }}
      />

      <FormDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        title="Add advisor"
        description="Enter the advisor's GUC email. Their full name appears once the email is valid."
        schema={advisorSchema}
        defaultValues={EMPTY_ADVISOR}
        submitLabel="Add advisor"
        successMessage="Advisor added and notified"
        onSubmit={async (values) => {
          await api.post('/advisors', values)
          await loadData()
        }}
      >
        {(form) => (
          <>
            <FormField
              form={form}
              name="email"
              label="Advisor GUC email"
              description="Use the @guc.edu.eg staff domain."
            >
              {(field) => <Input type="email" placeholder="advisor@guc.edu.eg" {...field} />}
            </FormField>
            <AdvisorPreview email={form.watch('email')} />
          </>
        )}
      </FormDialog>

      <FormDialog
        open={assignmentOpen}
        onOpenChange={setAssignmentOpen}
        title="Assign advisor"
        description="Assign or reassign an advisor without changing the student's schedule, requests, or plans."
        schema={assignmentSchema}
        defaultValues={EMPTY_ASSIGNMENT}
        submitLabel="Save assignment"
        successMessage="Advisor assignment saved"
        onSubmit={async (values) => {
          await api.patch(`/advisors/assignments/${values.studentId}`, {
            advisorId: values.advisorId,
          })
          await loadData()
        }}
      >
        {(form) => (
          <>
            <FormField form={form} name="studentId" label="Advising student">
              {({ value, onChange, ...field }) => (
                <div className="flex items-center gap-2">
                  <Select value={value} onValueChange={onChange}>
                    <SelectTrigger {...field}>
                      <SelectValue placeholder="Choose a student" />
                    </SelectTrigger>
                    <SelectContent>
                      {students.map((student) => (
                        <SelectItem key={student._id} value={student._id}>
                          {student.fullName} ({student.studentId})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {value && (
                    <StudentId
                      studentId={students.find((student) => student._id === value)?.studentId}
                    />
                  )}
                </div>
              )}
            </FormField>
            <FormField form={form} name="advisorId" label="Advisor">
              {({ value, onChange, ...field }) => (
                <Select value={value} onValueChange={onChange}>
                  <SelectTrigger {...field}>
                    <SelectValue placeholder="Choose an advisor" />
                  </SelectTrigger>
                  <SelectContent>
                    {assignableAdvisors.map((advisor) => (
                      <SelectItem key={advisor._id} value={advisor._id}>
                        {advisor.fullName} ({advisor.email})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </FormField>
            {unassignedStudents.length === 0 && (
              <p className="text-xs text-muted-foreground">
                All advising students currently have an advisor; selecting one will reassign them.
              </p>
            )}
          </>
        )}
      </FormDialog>

      <ConfirmDialog
        open={Boolean(removeAdvisor)}
        onOpenChange={(open) => !open && setRemoveAdvisor(null)}
        title={`Remove ${removeAdvisor?.fullName ?? 'this advisor'}?`}
        description="They lose their advisor functions and their current students are unassigned, but they keep their GUC account and can still log in. Existing schedules, requests, plans and advisor history are preserved."
        confirmLabel="Remove advisor"
        destructive
        successMessage="Advisor removed and notified"
        onConfirm={async () => {
          await api.delete(`/advisors/${encodeURIComponent(removeAdvisor.email)}`)
          await loadData()
          setRemoveAdvisor(null)
        }}
      />
    </>
  )
}

const GUC_STAFF_EMAIL = /^[^@\s]+@guc\.edu\.eg$/

// Req 11: once the typed email is a valid GUC staff email, show whose it is
// before the coordinator confirms.
function AdvisorPreview({ email }) {
  const value = String(email ?? '')
    .trim()
    .toLowerCase()
  const valid = GUC_STAFF_EMAIL.test(value)
  const [result, setResult] = useState({ email: '', advisor: null, error: '' })

  useEffect(() => {
    if (!valid) return undefined
    // Wait until typing pauses, so each keystroke doesn't send a request.
    const timer = setTimeout(() => {
      api
        .get('/advisors/lookup', { params: { email: value } })
        .then(({ data }) => setResult({ email: value, advisor: data, error: '' }))
        .catch((error) => setResult({ email: value, advisor: null, error: getErrorMessage(error) }))
    }, 400)
    return () => clearTimeout(timer)
  }, [valid, value])

  if (!valid) return null
  if (result.email !== value) {
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
        Looking up this email…
      </p>
    )
  }
  if (result.error) {
    return (
      <p role="alert" className="text-sm text-destructive">
        {result.error}
      </p>
    )
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-muted px-3 py-2">
      <div className="flex flex-col">
        <span className="text-sm font-medium">{result.advisor.fullName}</span>
        <span className="font-mono text-xs text-muted-foreground">{result.advisor.email}</span>
      </div>
      {result.advisor.inAdvisingSystem ? (
        <StatusBadge label="Already in the advising system" tone="warning" />
      ) : (
        <StatusBadge label="Can be added" tone="success" />
      )}
    </div>
  )
}
