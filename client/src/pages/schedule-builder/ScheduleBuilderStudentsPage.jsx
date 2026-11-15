import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import DataTable from '@/components/DataTable'
import EmptyState from '@/components/EmptyState'
import PageHeader from '@/components/PageHeader'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { SEASON_LABELS } from '@/constants'
import api, { getErrorMessage } from '@/lib/api'

export default function ScheduleBuilderStudentsPage() {
  const navigate = useNavigate()
  const [data, setData] = useState(null)
  const [term, setTerm] = useState('')
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    api
      .get('/schedule-builder/students', { signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return
        setData(data)
        setTerm(String(data.currentTerm ?? data.terms[0]?._id ?? ''))
      })
      .catch((failure) => {
        if (controller.signal.aborted) return
        const message = getErrorMessage(failure, 'Could not load advising students')
        setError(message)
        toast.error(message)
      })
    return () => controller.abort()
  }, [retry])
  const columns = [
    {
      accessorKey: 'studentId',
      header: 'Student ID',
      cell: ({ getValue }) => <span className="font-mono">{getValue()}</span>,
    },
    { accessorKey: 'fullName', header: 'Student' },
    {
      id: 'actions',
      header: 'Action',
      enableSorting: false,
      cell: ({ row }) => (
        <Button
          variant="outline"
          disabled={!term}
          onClick={() => navigate(`/students/${row.original._id}/schedule-builder?term=${term}`)}
        >
          Open builder
        </Button>
      ),
    },
  ]
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Schedule builder" breadcrumbs={[]} />
      <p className="text-sm text-muted-foreground">
        Choose an advising student and term to continue their draft schedule. Advisors can edit
        their assigned students; Coordinators can edit any advising student.
      </p>
      {error ? (
        <EmptyState
          title="Could not load students"
          description={error}
          action={
            <Button
              onClick={() => {
                setError('')
                setRetry((value) => value + 1)
              }}
            >
              Try again
            </Button>
          }
        />
      ) : !data ? (
        <Skeleton className="h-64 w-full" />
      ) : !data.terms.length ? (
        <EmptyState
          title="No academic terms"
          description="An Administrator must create a term before schedules can be built."
        />
      ) : (
        <>
          <div className="flex max-w-sm flex-col gap-2">
            <Label htmlFor="builder-term">Academic term</Label>
            <Select value={term} onValueChange={setTerm}>
              <SelectTrigger id="builder-term">
                <SelectValue placeholder="Choose a term" />
              </SelectTrigger>
              <SelectContent>
                {data.terms.map((item) => (
                  <SelectItem key={item._id} value={item._id}>
                    {SEASON_LABELS[item.season]} {item.academicYear}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <DataTable
            columns={columns}
            data={data.students}
            searchPlaceholder="Search students by name or ID"
            emptyState={{
              title: 'No advising students',
              description: 'No advising students are available for your account.',
            }}
          />
        </>
      )}
    </div>
  )
}
