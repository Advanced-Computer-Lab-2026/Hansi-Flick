import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { z } from 'zod'
import ConfirmDialog from '@/components/ConfirmDialog'
import DataTable from '@/components/DataTable'
import FormDialog from '@/components/form/FormDialog'
import FormField from '@/components/form/FormField'
import PageHeader from '@/components/PageHeader'
import StatusBadge from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { ACCOUNT_STATUS } from '@/constants'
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
  advisorId: z.string().min(1, 'Select an active advisor'),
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

  const activeAdvisors = useMemo(
    () => advisors.filter((advisor) => advisor.accountStatus === ACCOUNT_STATUS.ACTIVE),
    [advisors],
  )

  const columns = useMemo(
    () => [
      { accessorKey: 'fullName', header: 'Advisor' },
      {
        accessorKey: 'email',
        header: 'GUC email',
        cell: ({ getValue }) => <span className="font-mono text-xs">{getValue()}</span>,
      },
      {
        accessorKey: 'accountStatus',
        header: 'Status',
        cell: ({ getValue }) => <StatusBadge status={getValue()} />,
      },
      { accessorKey: 'assignedStudentCount', header: 'Assigned students' },
      {
        id: 'actions',
        header: 'Actions',
        enableSorting: false,
        cell: ({ row }) => (
          <Button
            variant="destructive"
            size="sm"
            disabled={row.original.accountStatus !== ACCOUNT_STATUS.ACTIVE}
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
            <span>{activeAdvisors.length} active advisors</span>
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
        searchPlaceholder="Search by advisor name or email"
        filters={[
          {
            column: 'accountStatus',
            label: 'Statuses',
            options: [
              { value: ACCOUNT_STATUS.ACTIVE, label: 'Active' },
              { value: ACCOUNT_STATUS.INACTIVE, label: 'Inactive' },
            ],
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
        description="Enter the advisor's GUC email. Their existing profile and full name will be shown after validation."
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
          <FormField
            form={form}
            name="email"
            label="Advisor GUC email"
            description="Use the @guc.edu.eg staff domain."
          >
            {(field) => <Input type="email" placeholder="advisor@guc.edu.eg" {...field} />}
          </FormField>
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
              )}
            </FormField>
            <FormField form={form} name="advisorId" label="Active advisor">
              {({ value, onChange, ...field }) => (
                <Select value={value} onValueChange={onChange}>
                  <SelectTrigger {...field}>
                    <SelectValue placeholder="Choose an advisor" />
                  </SelectTrigger>
                  <SelectContent>
                    {activeAdvisors.map((advisor) => (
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
        description="The advisor becomes inactive and current assignments are cleared. Existing schedules, requests, plans, and advisor history remain preserved."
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
