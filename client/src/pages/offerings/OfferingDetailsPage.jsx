import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { toast } from 'sonner'
import PageHeader from '@/components/PageHeader'
import EmptyState from '@/components/EmptyState'
import DataTable from '@/components/DataTable'
import StatusBadge from '@/components/StatusBadge'
import WeekCalendar from '@/components/WeekCalendar'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { DAY_LABELS, meetingFrequencyLabel, SLOT_TYPE_LABELS } from '@/constants'
import api, { getErrorMessage } from '@/lib/api'
import { eligibleLabel, termLabel } from './offering-helpers'

export default function OfferingDetailsPage() {
  const { id } = useParams()
  const [result, setResult] = useState(null)
  const [retry, setRetry] = useState(0)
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
  const groupColumns = [
    {
      id: 'group',
      accessorFn: (g) => `${SLOT_TYPE_LABELS[g.slotType]} ${g.groupNumber}`,
      header: 'Group',
      cell: ({ getValue, row }) => (
        <div>
          <span className="font-medium">{getValue()}</span>
          {row.original.lectureGroup != null && (
            <p className="text-muted-foreground text-xs">
              Lecture group {row.original.lectureGroup}
            </p>
          )}
          {row.original.needsMigration && (
            <p className="text-warning-foreground text-xs">
              Legacy meetings: review before publishing
            </p>
          )}
        </div>
      ),
    },
    {
      id: 'meetings',
      header: 'Meetings · Cairo time',
      accessorFn: (g) => g.meetings.map((m) => `${DAY_LABELS[m.day]} ${m.startTime}`).join(' '),
      cell: ({ row }) => (
        <div className="flex flex-col gap-2">
          {row.original.meetings.map((m, i) => (
            <div key={i}>
              <p className="whitespace-nowrap">
                {DAY_LABELS[m.day]}{' '}
                <span className="font-mono text-xs">
                  {m.startTime}–{m.endTime}
                </span>
              </p>
              <p className="text-muted-foreground text-xs">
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
      />
      <Tabs defaultValue="groups">
        <TabsList variant="line">
          <TabsTrigger value="groups">Groups and meetings</TabsTrigger>
          <TabsTrigger value="details">Offering details</TabsTrigger>
        </TabsList>
        <TabsContent value="groups" className="flex flex-col gap-5 pt-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-muted-foreground text-sm">
              Capacity is per group. Every-other-week meetings also count when checking clashes.
            </p>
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
          <p className="text-muted-foreground text-sm">
            All alternative groups are shown below; overlapping alternatives are not automatically a
            student timetable conflict.
          </p>
          <WeekCalendar slots={calendar} caption="All offering meetings · Cairo time" />
        </TabsContent>
        <TabsContent value="details" className="pt-4">
          <dl className="bg-card grid gap-6 rounded-xl border p-6 sm:grid-cols-2">
            <div>
              <dt className="text-muted-foreground text-sm">Academic term</dt>
              <dd className="mt-1 font-medium">{termLabel(offering.term)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground text-sm">Instructors</dt>
              <dd className="mt-1">{offering.instructors.join(', ')}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground text-sm">Eligible groups</dt>
              <dd className="mt-1">{eligibleLabel(offering.eligibleGroups)}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground text-sm">Curriculum hours</dt>
              <dd className="mt-1">
                Lecture: {offering.course.lectureHours} · Tutorial: {offering.course.tutorialHours}{' '}
                · Lab: {offering.course.labHours}
              </dd>
            </div>
          </dl>
        </TabsContent>
      </Tabs>
    </>
  )
}
