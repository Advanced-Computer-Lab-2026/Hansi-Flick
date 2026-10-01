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
import CreateTemplateSheet from './CreateTemplateSheet'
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
  const [createOpen, setCreateOpen] = useState(false)

  const term = chosenTerm || options?.currentTerm || ''
  const termLabel = options?.terms.find((t) => t._id === term)?.label ?? 'this term'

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

  const loading = !options || loaded.term !== term || loaded.reloadCount !== reloadCount
  const templates = useMemo(() => (loaded.term === term ? loaded.templates : []), [loaded, term])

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

  const handleCreated = (template) => {
    setChosenTerm(template.term._id)
    setReloadCount((count) => count + 1)
  }

  return (
    <>
      <PageHeader
        title="Schedule templates"
        meta={
          <span>Standard weekly schedules for normal students, by major, semester and group</span>
        }
        actions={
          <Button onClick={() => setCreateOpen(true)} disabled={!options}>
            <Plus data-icon="inline-start" aria-hidden="true" />
            Create template
          </Button>
        }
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
        emptyState={{
          title: `No templates in ${termLabel}`,
          description: 'Create one for each major, semester and study group of normal students.',
          action: (
            <Button variant="outline" onClick={() => setCreateOpen(true)}>
              Create template
            </Button>
          ),
        }}
      />

      {options && (
        <CreateTemplateSheet
          open={createOpen}
          onOpenChange={setCreateOpen}
          terms={options.terms}
          defaultTerm={term}
          onCreated={handleCreated}
        />
      )}
    </>
  )
}
