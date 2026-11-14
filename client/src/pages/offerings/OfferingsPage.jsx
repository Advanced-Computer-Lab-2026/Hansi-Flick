import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { Plus, BookOpen, Copy } from 'lucide-react'
import { toast } from 'sonner'
import DataTable from '@/components/DataTable'
import EmptyState from '@/components/EmptyState'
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
import { Skeleton } from '@/components/ui/skeleton'
import { PUBLICATION_STATUS, PUBLICATION_STATUS_LABELS } from '@/constants'
import api, { getErrorMessage } from '@/lib/api'
import OfferingForm from './OfferingForm'
import DuplicateOfferingsForm from './DuplicateOfferingsForm'
import DuplicationResults from './DuplicationResults'
import { eligibleLabel, termLabel } from './offering-helpers'

const columns = [
  {
    id: 'code',
    accessorFn: (o) => o.course?.code ?? 'Missing course',
    header: 'Course code',
    cell: ({ getValue }) => <span className="font-mono">{getValue()}</span>,
  },
  {
    id: 'name',
    accessorFn: (o) => o.course?.name ?? 'Catalogue record unavailable',
    header: 'Course',
  },
  { id: 'instructors', accessorFn: (o) => o.instructors.join(', '), header: 'Instructors' },
  {
    id: 'eligible',
    accessorFn: (o) => eligibleLabel(o.eligibleGroups),
    header: 'Eligible groups',
    filterFn: (row, _columnId, semester) =>
      row.original.eligibleGroups.some((group) => String(group.semester) === semester),
  },
  {
    accessorKey: 'publicationStatus',
    header: 'Status',
    cell: ({ getValue }) => <StatusBadge status={getValue()} />,
  },
]
export default function OfferingsPage() {
  const navigate = useNavigate()
  const [search, setSearch] = useSearchParams()
  const termId = search.get('term') ?? ''
  const [options, setOptions] = useState(null)
  const [result, setResult] = useState(null)
  const [retry, setRetry] = useState(0)
  const [open, setOpen] = useState(false)
  const [duplicateOpen, setDuplicateOpen] = useState(false)
  const [duplication, setDuplication] = useState(null)
  useEffect(() => {
    let active = true
    Promise.all([api.get('/terms'), api.get('/courses')])
      .then(([terms, courses]) => {
        if (!active) return
        setOptions({ terms: terms.data, courses: courses.data })
      })
      .catch((error) => {
        if (active) setOptions({ error: getErrorMessage(error) })
      })
    return () => {
      active = false
    }
  }, [retry])
  useEffect(() => {
    if (!termId && options?.terms?.length) {
      const now = new Date()
      const current =
        options.terms.find((t) => new Date(t.termStart) <= now && new Date(t.termEnd) >= now) ??
        options.terms[0]
      setSearch({ term: current._id }, { replace: true })
    }
  }, [options, termId, setSearch])
  useEffect(() => {
    if (!termId) return
    let active = true
    api
      .get('/course-offerings', { params: { term: termId } })
      .then(({ data }) => {
        if (active) setResult({ term: termId, data })
      })
      .catch((error) => {
        if (active) setResult({ term: termId, error: getErrorMessage(error) })
      })
    return () => {
      active = false
    }
  }, [termId, retry])
  const term = options?.terms?.find((t) => t._id === termId)
  const error = options?.error ?? (result?.term === termId ? result.error : null)
  const loading = !options || Boolean(termId && result?.term !== termId)
  const offerings = result?.term === termId ? (result.data ?? []) : []
  const retryLoad = () => {
    setResult(null)
    setOptions(null)
    setRetry((n) => n + 1)
    toast('Retrying course offerings')
  }
  return (
    <>
      <PageHeader
        title="Course offerings"
        meta="Manage the courses, groups and meetings offered in each academic term."
        actions={
          <>
            <Button
              variant="outline"
              disabled={
                !term ||
                loading ||
                Boolean(error) ||
                !options?.terms?.some(
                  (source) => new Date(source.termStart) < new Date(term.termStart),
                )
              }
              onClick={() => setDuplicateOpen(true)}
            >
              <Copy /> Duplicate offerings
            </Button>
            <Button
              disabled={!term || !options?.courses?.length || loading || Boolean(error)}
              onClick={() => setOpen(true)}
            >
              <Plus />
              Create offering
            </Button>
          </>
        }
      />
      {term &&
        options?.terms &&
        !options.terms.some((source) => new Date(source.termStart) < new Date(term.termStart)) && (
          <p className="text-sm text-muted-foreground">
            Duplication needs an earlier source term. Select a later target term or create one in
            Academic terms.
          </p>
        )}
      {duplication?.targetTerm === termId && options?.courses && (
        <DuplicationResults
          result={duplication}
          terms={options.terms}
          courses={options.courses}
          onRefresh={async () => {
            const responses = await Promise.all(
              duplication.copied.map((item) => api.get(`/course-offerings/${item.offeringId}`)),
            )
            const conflicts = [
              ...new Map(
                responses
                  .flatMap(({ data }) => data.conflicts ?? [])
                  .map((conflict) => [JSON.stringify(conflict), conflict]),
              ).values(),
            ]
            setDuplication((current) =>
              current === duplication ? { ...current, conflicts } : current,
            )
            setRetry((value) => value + 1)
          }}
        />
      )}
      {!options && <Skeleton className="h-10 w-72" />}
      {options?.terms?.length > 0 && (
        <div className="flex max-w-sm flex-col gap-2">
          <Label htmlFor="offering-term">Academic term</Label>
          <Select value={termId} onValueChange={(value) => setSearch({ term: value })}>
            <SelectTrigger id="offering-term" className="w-full">
              <SelectValue placeholder="Choose a term" />
            </SelectTrigger>
            <SelectContent>
              {options.terms.map((t) => (
                <SelectItem key={t._id} value={t._id}>
                  {termLabel(t)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      {error ? (
        <EmptyState
          title="Could not load offerings"
          description={error}
          action={
            <Button variant="outline" onClick={retryLoad}>
              Try again
            </Button>
          }
        />
      ) : options?.terms?.length === 0 ? (
        <EmptyState
          title="Create an academic term first"
          description="Every offering belongs to an existing term."
          action={
            <Button asChild>
              <Link to="/terms">Go to Academic terms</Link>
            </Button>
          }
        />
      ) : options?.terms?.length && !term && !loading ? (
        <EmptyState
          title="Choose an existing term"
          description="The term in this link is no longer available. Select another term above."
        />
      ) : (
        <>
          {options?.courses?.length === 0 && (
            <EmptyState
              title="Add a catalogue course first"
              description="Offerings use existing catalogue courses."
              action={
                <Button asChild>
                  <Link to="/courses">Go to Course catalogue</Link>
                </Button>
              }
            />
          )}
          <DataTable
            columns={columns}
            data={offerings}
            loading={loading}
            searchPlaceholder="Search courses or instructors"
            onRowClick={(offering) => navigate(`/course-offerings/${offering._id}`)}
            filters={[
              {
                column: 'eligible',
                label: 'Semesters',
                options: Array.from({ length: 10 }, (_, index) => ({
                  value: String(index + 1),
                  label: `Semester ${index + 1}`,
                })),
              },
              {
                column: 'publicationStatus',
                label: 'Status',
                options: Object.values(PUBLICATION_STATUS).map((value) => ({
                  value,
                  label: PUBLICATION_STATUS_LABELS[value],
                })),
              },
            ]}
            emptyState={{
              icon: BookOpen,
              title: 'No offerings in this term',
              description: 'Create a draft offering to add instructors and teaching groups.',
              action: options?.courses?.length ? (
                <Button onClick={() => setOpen(true)} disabled={!term}>
                  <Plus />
                  Create offering
                </Button>
              ) : undefined,
            }}
          />
        </>
      )}
      {term && open && (
        <OfferingForm
          open={open}
          onOpenChange={setOpen}
          term={term}
          courses={options.courses}
          taken={new Set(offerings.map((o) => o.course?._id))}
          onCreated={(offering) => navigate(`/course-offerings/${offering._id}`)}
        />
      )}
      {term && duplicateOpen && (
        <DuplicateOfferingsForm
          open={duplicateOpen}
          onOpenChange={setDuplicateOpen}
          terms={options.terms}
          targetTerm={term}
          onDuplicated={(data) => {
            setDuplication(data)
            setSearch({ term: data.targetTerm })
            setResult(null)
            setRetry((value) => value + 1)
          }}
        />
      )}
    </>
  )
}
