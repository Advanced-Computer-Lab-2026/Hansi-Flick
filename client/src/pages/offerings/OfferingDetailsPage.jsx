import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { z } from 'zod'
import { toast } from 'sonner'
import { Plus, Pencil, Trash2 } from 'lucide-react'
import PageHeader from '@/components/PageHeader'
import OfferingConflicts from './OfferingConflicts'
import EmptyState from '@/components/EmptyState'
import DataTable from '@/components/DataTable'
import StatusBadge from '@/components/StatusBadge'
import ConfirmDialog from '@/components/ConfirmDialog'
import FormDialog from '@/components/form/FormDialog'
import WeekCalendar from '@/components/WeekCalendar'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  DAY_LABELS,
  meetingFrequencyLabel,
  PUBLICATION_STATUS,
  SLOT_TYPE_LABELS,
  formatTime,
  formatTimeRange,
} from '@/constants'
import api, { getErrorMessage } from '@/lib/api'
import GroupForm from './GroupForm'
import { InstructorFields } from './GroupFields'
import EligibleGroupsField from './EligibleGroupsField'
import {
  eligibleGroupsSchema,
  eligibleLabel,
  groupKeys,
  groupTypes,
  instructorsSchema,
  isElective,
  keysToGroups,
  termLabel,
} from './offering-helpers'

export default function OfferingDetailsPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [result, setResult] = useState(null)
  const [retry, setRetry] = useState(0)
  const [groupForm, setGroupForm] = useState(null)
  const [edit, setEdit] = useState(false)
  const [confirm, setConfirm] = useState(null)
  useEffect(() => {
    let active = true
    api
      .get(`/course-offerings/${id}`)
      .then(({ data }) => {
        if (active) setResult({ id, data })
      })
      .catch((error) => {
        if (active) setResult({ id, error: getErrorMessage(error) })
      })
    return () => {
      active = false
    }
  }, [id, retry])
  const offering = result?.id === id ? result.data : null
  const error = result?.id === id ? result.error : null
  const save = (data) => setResult({ id, data })
  const breadcrumbs = [
    {
      label: 'Course offerings',
      to: offering?.term ? `/course-offerings?term=${offering.term._id}` : '/course-offerings',
    },
  ]
  if (error)
    return (
      <>
        <PageHeader title="Offering details" breadcrumbs={breadcrumbs} />
        <EmptyState
          title="Could not load offering"
          description={error}
          action={
            <Button
              onClick={() => {
                setResult(null)
                setRetry((n) => n + 1)
                toast('Retrying offering')
              }}
            >
              Try again
            </Button>
          }
        />
      </>
    )
  if (!offering)
    return (
      <>
        <PageHeader title="Offering details" breadcrumbs={breadcrumbs} />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-64 w-full" />
      </>
    )
  if (!offering.course || !offering.term)
    return (
      <>
        <PageHeader title="Offering details" breadcrumbs={breadcrumbs} />
        <EmptyState
          title="Missing course or term"
          description="This offering references a record that no longer exists. Ask the team to repair the reference."
          action={
            <Button asChild>
              <Link to="/course-offerings">Back to offerings</Link>
            </Button>
          }
        />
      </>
    )
  const published = offering.publicationStatus === PUBLICATION_STATUS.PUBLISHED
  const groupColumns = [
    {
      id: 'group',
      accessorFn: (g) => `${SLOT_TYPE_LABELS[g.slotType]} ${g.groupNumber}`,
      header: 'Group',
      cell: ({ getValue, row }) => (
        <div>
          <span className="font-medium">{getValue()}</span>
          {row.original.lectureGroup != null && (
            <p className="text-xs text-muted-foreground">
              Lecture group {row.original.lectureGroup}
            </p>
          )}
          {row.original.needsMigration && (
            <p className="text-xs text-warning-foreground">
              Legacy meetings: review before publishing
            </p>
          )}
        </div>
      ),
    },
    {
      id: 'meetings',
      header: 'Meetings · Cairo time',
      accessorFn: (g) =>
        g.meetings.map((m) => `${DAY_LABELS[m.day]} ${formatTime(m.startTime)}`).join(' '),
      cell: ({ row }) => (
        <div className="flex flex-col gap-2">
          {row.original.meetings.map((m, i) => (
            <div key={i}>
              <p className="whitespace-nowrap">
                {DAY_LABELS[m.day]}{' '}
                <span className="font-mono text-xs">{formatTimeRange(m.startTime, m.endTime)}</span>
              </p>
              <p className="text-xs text-muted-foreground">
                <span className="font-mono">{m.room}</span> · {meetingFrequencyLabel(m)}
              </p>
            </div>
          ))}
        </div>
      ),
    },
    { accessorKey: 'maxCapacity', header: 'Capacity' },
    { accessorKey: 'assignedCount', header: 'Assigned' },
    { accessorKey: 'remainingCapacity', header: 'Remaining' },
    {
      id: 'actions',
      header: 'Actions',
      enableSorting: false,
      cell: ({ row }) => (
        <div className="flex gap-1">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setGroupForm({ group: row.original })}
            aria-label={`Edit ${SLOT_TYPE_LABELS[row.original.slotType]} ${row.original.groupNumber}`}
          >
            <Pencil />
            Edit
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setConfirm({ kind: 'group', group: row.original })}
            aria-label={`Delete ${SLOT_TYPE_LABELS[row.original.slotType]} ${row.original.groupNumber}`}
          >
            <Trash2 />
            Delete
          </Button>
        </div>
      ),
    },
  ]
  const calendar = offering.groups.flatMap((g) =>
    g.meetings.map((meeting, index) => ({
      ...meeting,
      id: `${g._id}-${index}`,
      slotType: g.slotType,
      groupNumber: g.groupNumber,
      courseCode: offering.course.code,
      courseName: offering.course.name,
    })),
  )
  const confirmTitle =
    confirm?.kind === 'group'
      ? `Delete ${SLOT_TYPE_LABELS[confirm.group.slotType].toLowerCase()} group ${confirm.group.groupNumber}?`
      : confirm?.kind === 'delete'
        ? `Delete ${offering.course.code} offering?`
        : `${published ? 'Unpublish' : 'Publish'} ${offering.course.code}?`
  const confirmDescription =
    confirm?.kind === 'group'
      ? 'This deletes this group and every meeting in it. Assigned students and schedule-template references block deletion. Lecture groups with tutorials or labs cannot be deleted.'
      : confirm?.kind === 'delete'
        ? 'This deletes this offering and all its groups and meetings. The catalogue course remains. Student assignments and template references block deletion.'
        : published
          ? 'The offering will no longer be available for schedule creation. Any student schedule using it blocks this action.'
          : 'All required groups and meetings will be checked before this offering becomes available for scheduling.'
  return (
    <>
      <PageHeader
        title={offering.course.code}
        breadcrumbs={breadcrumbs}
        meta={
          <>
            <span>{offering.course.name}</span>
            <span>{termLabel(offering.term)}</span>
            <StatusBadge status={offering.publicationStatus} />
          </>
        }
        actions={
          <>
            <Button
              variant="outline"
              onClick={() => {
                setResult(null)
                setRetry((value) => value + 1)
                toast('Refreshing offering and conflicts')
              }}
            >
              Refresh
            </Button>
            <Button variant="outline" onClick={() => setEdit(true)}>
              <Pencil />
              Edit instructors
            </Button>
            <Button variant="outline" onClick={() => setConfirm({ kind: 'publication' })}>
              {published ? 'Unpublish' : 'Publish'}
            </Button>
            <Button variant="outline" onClick={() => setConfirm({ kind: 'delete' })}>
              <Trash2 />
              Delete offering
            </Button>
          </>
        }
      />
      <OfferingConflicts conflicts={offering.conflicts} />
      <Tabs defaultValue="groups">
        <TabsList variant="line">
          <TabsTrigger value="groups">Groups and meetings</TabsTrigger>
          <TabsTrigger value="details">Offering details</TabsTrigger>
        </TabsList>
        <TabsContent value="groups" className="flex flex-col gap-5 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">
              Capacity is per group. Every-other-week meetings in odd and even weeks alternate, so
              they don't clash.
            </p>
            <Button
              onClick={() => setGroupForm({ group: null })}
              disabled={!groupTypes(offering.course).length}
            >
              <Plus />
              Add group
            </Button>
          </div>
          <DataTable
            columns={groupColumns}
            data={offering.groups}
            searchPlaceholder="Search groups or meeting days"
            emptyState={{
              title: 'No groups yet',
              description: 'Add the lecture, tutorial and lab groups this course requires.',
            }}
          />
          <p className="text-sm text-muted-foreground">
            Every group of this course is shown below. Groups at the same time are alternatives for
            different students, so they are not a clash.
          </p>
          <WeekCalendar
            slots={calendar}
            caption="All offering meetings · Cairo time"
            markClashes={false}
          />
        </TabsContent>
        <TabsContent value="details" className="pt-4">
          <dl className="grid gap-6 rounded-xl border bg-card p-6 sm:grid-cols-2">
            <div>
              <dt className="text-sm text-muted-foreground">Academic term</dt>
              <dd className="mt-1 font-medium">{termLabel(offering.term)}</dd>
            </div>
            <div>
              <dt className="text-sm text-muted-foreground">Instructors</dt>
              <dd className="mt-1">{offering.instructors.join(', ')}</dd>
            </div>
            <div>
              <dt className="text-sm text-muted-foreground">Eligible groups</dt>
              <dd className="mt-1">{eligibleLabel(offering.eligibleGroups)}</dd>
            </div>
            <div>
              <dt className="text-sm text-muted-foreground">Curriculum hours</dt>
              <dd className="mt-1">
                Lecture: {offering.course.lectureHours} · Tutorial: {offering.course.tutorialHours}{' '}
                · Lab: {offering.course.labHours}
              </dd>
            </div>
          </dl>
        </TabsContent>
      </Tabs>
      {groupForm && (
        <GroupForm
          open
          onOpenChange={(next) => {
            if (!next) setGroupForm(null)
          }}
          offering={offering}
          group={groupForm.group}
          onSaved={save}
        />
      )}
      {edit && (
        <FormDialog
          open
          onOpenChange={setEdit}
          title={isElective(offering.course) ? 'Edit offering' : 'Edit instructors'}
          description={
            isElective(offering.course)
              ? 'Eligible groups can be added; once students are scheduled, groups can no longer be removed.'
              : 'The course, term and curriculum eligibility stay linked to this offering.'
          }
          schema={
            isElective(offering.course)
              ? z.object({ instructors: instructorsSchema, eligibleGroups: eligibleGroupsSchema })
              : z.object({ instructors: instructorsSchema })
          }
          defaultValues={
            isElective(offering.course)
              ? {
                  instructors: offering.instructors,
                  eligibleGroups: groupKeys(offering.eligibleGroups),
                }
              : { instructors: offering.instructors }
          }
          submitLabel="Save changes"
          successMessage="Offering updated"
          onSubmit={async ({ eligibleGroups, ...values }) => {
            const { data } = await api.patch(`/course-offerings/${id}`, {
              ...values,
              ...(eligibleGroups ? { eligibleGroups: keysToGroups(eligibleGroups) } : {}),
            })
            save(data)
          }}
        >
          {(form) => (
            <>
              <InstructorFields form={form} />
              {isElective(offering.course) && <EligibleGroupsField form={form} />}
            </>
          )}
        </FormDialog>
      )}
      <ConfirmDialog
        open={Boolean(confirm)}
        onOpenChange={(next) => {
          if (!next) setConfirm(null)
        }}
        title={confirmTitle}
        description={confirmDescription}
        destructive={confirm?.kind !== 'publication' || published}
        confirmLabel={
          confirm?.kind === 'group'
            ? 'Delete group'
            : confirm?.kind === 'delete'
              ? 'Delete offering'
              : published
                ? 'Unpublish'
                : 'Publish'
        }
        successMessage={
          confirm?.kind === 'group'
            ? 'Group deleted'
            : confirm?.kind === 'delete'
              ? 'Offering deleted'
              : published
                ? 'Offering unpublished'
                : 'Offering published'
        }
        onConfirm={async () => {
          if (confirm.kind === 'delete') {
            await api.delete(`/course-offerings/${id}`)
            navigate(`/course-offerings?term=${offering.term._id}`)
            return
          }
          const { data } =
            confirm.kind === 'group'
              ? await api.delete(`/course-offerings/${id}/groups/${confirm.group._id}`)
              : await api.patch(`/course-offerings/${id}/publication`, {
                  publicationStatus: published
                    ? PUBLICATION_STATUS.DRAFT
                    : PUBLICATION_STATUS.PUBLISHED,
                })
          save(data)
        }}
      />
    </>
  )
}
