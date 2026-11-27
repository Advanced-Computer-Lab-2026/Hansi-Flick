import { useCallback, useEffect, useState } from 'react'
import { Eye, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import PageHeader from '@/components/PageHeader'
import DataTable from '@/components/DataTable'
import EmptyState from '@/components/EmptyState'
import { Button } from '@/components/ui/button'
import { COURSE_TYPES, COURSE_TYPE_LABELS, MAJORS, FACULTIES } from '@/constants'
import api, { getErrorMessage } from '@/lib/api'
import CourseForm from './CourseForm'
import CsvImport from './CsvImport'
import CourseDetails from './CourseDetails'
import ConfirmDialog from '@/components/ConfirmDialog'

export default function CataloguePage() {
  const [courses, setCourses] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [importOpen, setImportOpen] = useState(false)
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [details, setDetails] = useState(null)
  const [deleting, setDeleting] = useState(null)
  const reload = useCallback(async () => {
    setLoading(true)
    try {
      const { data } = await api.get('/courses')
      setCourses(data)
      setError('')
    } catch (failure) {
      setError(getErrorMessage(failure))
    } finally {
      setLoading(false)
    }
  }, [])
  useEffect(() => {
    let cancelled = false
    api.get('/courses').then(
      ({ data }) => {
        if (!cancelled) {
          setCourses(data)
          setLoading(false)
        }
      },
      (failure) => {
        if (!cancelled) {
          setError(getErrorMessage(failure))
          setLoading(false)
        }
      },
    )
    return () => {
      cancelled = true
    }
  }, [])
  const view = async (course) => {
    try {
      const { data } = await api.get(`/courses/${course._id}`)
      setDetails(data)
    } catch (failure) {
      toast.error(getErrorMessage(failure))
    }
  }
  const columns = [
    {
      accessorKey: 'code',
      header: 'Code',
      cell: ({ getValue }) => <span className="font-mono">{getValue()}</span>,
    },
    { accessorKey: 'name', header: 'Course' },
    {
      accessorKey: 'courseType',
      header: 'Type',
      cell: ({ getValue }) => COURSE_TYPE_LABELS[getValue()],
    },
    { accessorKey: 'creditHours', header: 'Credits' },
    {
      id: 'majors',
      accessorFn: (course) => course.curriculum.map((item) => item.major),
      header: 'Majors',
      cell: ({ getValue }) => getValue().join(', '),
    },
    {
      id: 'actions',
      header: 'Actions',
      enableSorting: false,
      cell: ({ row }) => (
        <div className="flex gap-1">
          {/* Outlined with icons so they read as buttons; Delete is red. */}
          <Button variant="outline" size="sm" onClick={() => view(row.original)}>
            <Eye aria-hidden="true" />
            View
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setEditing(row.original)
              setFormOpen(true)
            }}
          >
            <Pencil aria-hidden="true" />
            Edit
          </Button>
          <Button variant="destructive" size="sm" onClick={() => setDeleting(row.original)}>
            <Trash2 aria-hidden="true" />
            Delete
          </Button>
        </div>
      ),
    },
  ]
  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title="Course catalogue"
        meta={`${FACULTIES.MET} faculty · Core, elective and humanities courses`}
        actions={
          <>
            <Button variant="outline" onClick={() => setImportOpen(true)}>
              Import CSV
            </Button>
            <Button
              onClick={() => {
                setEditing(null)
                setFormOpen(true)
              }}
            >
              <Plus />
              Create course
            </Button>
          </>
        }
      />
      {error ? (
        <EmptyState
          title="Could not load courses"
          description={error}
          action={
            <Button variant="outline" onClick={reload}>
              Try again
            </Button>
          }
        />
      ) : (
        <DataTable
          columns={columns}
          data={courses}
          loading={loading}
          searchPlaceholder="Search courses by code or name"
          filters={[
            {
              column: 'courseType',
              label: 'Types',
              options: Object.values(COURSE_TYPES).map((value) => ({
                value,
                label: COURSE_TYPE_LABELS[value],
              })),
            },
            {
              column: 'majors',
              label: 'Majors',
              options: [MAJORS.CSEN, MAJORS.DMET].map((value) => ({ value, label: value })),
            },
          ]}
          emptyState={{
            title: 'No courses yet',
            description: 'Create a course to start the catalogue.',
          }}
        />
      )}
      <CsvImport open={importOpen} onOpenChange={setImportOpen} onImported={reload} />
      <CourseForm
        open={formOpen}
        onOpenChange={setFormOpen}
        course={editing}
        courses={courses}
        onSaved={reload}
      />
      <ConfirmDialog
        open={Boolean(deleting)}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={`Delete ${deleting?.code ?? 'course'}?`}
        description="This permanently removes the course from the catalogue. Courses used by offerings, academic records, schedules or prerequisites cannot be deleted."
        confirmLabel="Delete course"
        destructive
        successMessage="Course deleted"
        onConfirm={async () => {
          await api.delete(`/courses/${deleting._id}`)
          await reload()
        }}
      />
      <CourseDetails course={details} onClose={() => setDetails(null)} />
    </div>
  )
}
