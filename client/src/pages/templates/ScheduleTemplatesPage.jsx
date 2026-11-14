import { useEffect, useMemo, useState } from 'react'
import { Plus } from 'lucide-react'
import { toast } from 'sonner'
import DataTable from '@/components/DataTable'
import PageHeader from '@/components/PageHeader'
import StatusBadge from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { PUBLICATION_STATUS, PUBLICATION_STATUS_LABELS } from '@/constants'
import api, { getErrorMessage } from '@/lib/api'
import AssignStudentsDialog from './AssignStudentsDialog'
import ElectivesDialog from './ElectivesDialog'
import TemplateDetailsDialog from './TemplateDetailsDialog'
import TemplateFormSheet from './TemplateFormSheet'
import { TEMPLATE_MAJORS } from './template-helpers'

// Owner: Goda (reqs 28–30). Standard schedule templates for normal students.

const formatDate = (value) =>
  new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })

const COLUMNS = [
  { accessorKey: 'major', header: 'Major' },
  { accessorKey: 'semester', header: 'Semester' },
  { accessorKey: 'studyGroup', header: 'Group' },
  {
    id: 'courses',
    header: 'Courses',
    accessorFn: (template) =>
      template.entries
        .map((entry) => entry.course.code)
        .sort()
        .join(', '),
    cell: ({ getValue }) =>
      getValue() ? (
        <span className="font-mono text-xs">{getValue()}</span>
      ) : (
        <span className="text-muted-foreground">No courses yet</span>
      ),
    enableSorting: false,
  },
  {
    id: 'creditHours',
    header: 'Credit hours',
    accessorFn: (template) =>
      template.entries.reduce((sum, entry) => sum + entry.course.creditHours, 0),
    cell: ({ getValue }) => <span className="font-mono">{getValue()}</span>,
  },
  {
    accessorKey: 'studentCount',
    header: 'Students',
    cell: ({ getValue }) => <span className="font-mono">{getValue()}</span>,
  },
  {
    accessorKey: 'status',
    header: 'Status',
    cell: ({ getValue }) => <StatusBadge status={getValue()} />,
  },
  {
    accessorKey: 'updatedAt',
    header: 'Last updated',
    cell: ({ getValue }) => formatDate(getValue()),
  },
]

export default function ScheduleTemplatesPage() {
  const [options, setOptions] = useState(null)
  const [chosenTerm, setChosenTerm] = useState('')
  const [loaded, setLoaded] = useState({ term: null, templates: [] })
  const [reloadCount, setReloadCount] = useState(0)

  // Create (template: null) or edit the given template.
  const [form, setForm] = useState({ open: false, template: null, studentCount: 0 })
  // The template whose details dialog is open, and its loaded { template, students }.
  const [detailsId, setDetailsId] = useState(null)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [detailsLoaded, setDetailsLoaded] = useState({ id: null, data: null })
  const [detailsReload, setDetailsReload] = useState(0)
  const [assignOpen, setAssignOpen] = useState(false)
  const [electivesOpen, setElectivesOpen] = useState(false)

  const term = chosenTerm || options?.currentTerm || ''
  const termLabel = options?.terms.find((t) => t._id === term)?.label ?? 'this term'
  const reloadList = () => setReloadCount((count) => count + 1)

  useEffect(() => {
    api
      .get('/schedule-templates/options')
      .then(({ data }) => setOptions(data))
      .catch((error) => toast.error(getErrorMessage(error)))
  }, [])

  useEffect(() => {
    if (!term) return undefined
    let cancelled = false
    api
      .get('/schedule-templates', { params: { term } })
      .then(({ data }) => !cancelled && setLoaded({ term, templates: data, reloadCount }))
      .catch((error) => !cancelled && toast.error(getErrorMessage(error)))
    return () => {
      cancelled = true
    }
  }, [term, reloadCount])

  useEffect(() => {
    if (!detailsId) return undefined
    let cancelled = false
    api
      .get(`/schedule-templates/${detailsId}`)
      .then(({ data }) => !cancelled && setDetailsLoaded({ id: detailsId, data }))
      .catch((error) => !cancelled && toast.error(getErrorMessage(error)))
    return () => {
      cancelled = true
    }
  }, [detailsId, detailsReload])

  const loading = !options || loaded.term !== term || loaded.reloadCount !== reloadCount
  const templates = useMemo(() => (loaded.term === term ? loaded.templates : []), [loaded, term])
  const details = detailsLoaded.id === detailsId ? detailsLoaded.data : null

  const filters = useMemo(
    () => [
      {
        column: 'major',
        label: 'Majors',
        options: TEMPLATE_MAJORS.map((major) => ({ value: major, label: major })),
      },
      {
        column: 'semester',
        label: 'Semesters',
        options: [...new Set(templates.map((t) => t.semester))]
          .sort((a, b) => a - b)
          .map((semester) => ({ value: String(semester), label: `Semester ${semester}` })),
      },
      {
        column: 'status',
        label: 'Statuses',
        options: Object.values(PUBLICATION_STATUS).map((status) => ({
          value: status,
          label: PUBLICATION_STATUS_LABELS[status],
        })),
      },
    ],
    [templates],
  )

  const openCreate = () => setForm({ open: true, template: null, studentCount: 0 })
  const openDetails = (template) => {
    setDetailsId(template._id)
    setDetailsOpen(true)
  }
  const openEdit = () => {
    setDetailsOpen(false)
    setForm({ open: true, template: details.template, studentCount: details.students.length })
  }
  const handleSaved = (template) => {
    setChosenTerm(template.term._id)
    reloadList()
    // After editing, show the updated template again.
    if (form.template) {
      setDetailsReload((count) => count + 1)
      setDetailsOpen(true)
    }
  }
  const handleAssigned = () => {
    reloadList()
    setDetailsReload((count) => count + 1)
  }

  return (
    <>
      <PageHeader
        title="Schedule templates"
        meta={
          <span>Standard weekly schedules for normal students, by major, semester and group</span>
        }
        actions={
          <>
            <Button variant="outline" onClick={() => setElectivesOpen(true)} disabled={!term}>
              Electives
            </Button>
            <Button onClick={openCreate} disabled={!options}>
              <Plus data-icon="inline-start" aria-hidden="true" />
              Create template
            </Button>
          </>
        }
      />
      <ElectivesDialog
        open={electivesOpen}
        onOpenChange={setElectivesOpen}
        term={term}
        termLabel={termLabel}
      />

      <div className="flex items-center gap-3">
        <Label htmlFor="template-term">Term</Label>
        <Select value={term} onValueChange={setChosenTerm} disabled={!options}>
          <SelectTrigger id="template-term" className="h-9 w-56 bg-card">
            <SelectValue placeholder="Loading terms" />
          </SelectTrigger>
          <SelectContent>
            {options?.terms.map((t) => (
              <SelectItem key={t._id} value={t._id}>
                {t.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <DataTable
        columns={COLUMNS}
        data={templates}
        loading={loading}
        searchPlaceholder="Search by course code"
        filters={filters}
        initialSorting={[{ id: 'semester', desc: false }]}
        onRowClick={openDetails}
        emptyState={{
          title: `No templates in ${termLabel}`,
          description: 'Create one for each major, semester and study group of normal students.',
          action: (
            <Button variant="outline" onClick={openCreate}>
              Create template
            </Button>
          ),
        }}
      />

      {options && (
        <TemplateFormSheet
          open={form.open}
          onOpenChange={(open) => setForm((current) => ({ ...current, open }))}
          terms={options.terms}
          defaultTerm={term}
          template={form.template}
          studentCount={form.studentCount}
          onSaved={handleSaved}
        />
      )}

      <TemplateDetailsDialog
        open={detailsOpen}
        onOpenChange={setDetailsOpen}
        details={details}
        onEdit={openEdit}
        onAssign={() => setAssignOpen(true)}
      />

      <AssignStudentsDialog
        open={assignOpen}
        onOpenChange={setAssignOpen}
        template={details?.template}
        onAssigned={handleAssigned}
      />
    </>
  )
}
