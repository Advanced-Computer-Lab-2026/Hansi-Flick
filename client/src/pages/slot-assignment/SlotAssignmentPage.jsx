import { useCallback, useEffect, useState } from 'react'
import { useParams, useSearchParams } from 'react-router'
import ScheduleSteps, { StepFooter } from '@/components/ScheduleSteps'
import { toast } from 'sonner'
import ConfirmDialog from '@/components/ConfirmDialog'
import EmptyState from '@/components/EmptyState'
import PageHeader from '@/components/PageHeader'
import StatusBadge from '@/components/StatusBadge'
import StudentId from '@/components/StudentId'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  DAY_LABELS,
  ROLES,
  SCHEDULE_STATUS,
  SCHEDULE_STATUS_LABELS,
  SLOT_TYPE_LABELS,
  SLOT_TYPES,
  formatTimeRange,
} from '@/constants'
import { useAuth } from '@/context/auth-context'
import api, { getErrorMessage } from '@/lib/api'
import { stepPath } from '@/lib/schedule-steps'
import { optionalIds } from '@/pages/schedule-builder/builder-helpers'
import { cn } from '@/lib/utils'
import StudentScheduleView from '@/pages/schedules/StudentScheduleView'
import { describeMeeting } from '@/pages/schedules/schedule-helpers'
import SchedulingPreferences from '@/pages/student-workspace/SchedulingPreferences'
import RecoveryPlanWindow from '@/pages/schedule-builder/RecoveryPlanWindow'
import ReopenScheduleBanner from '@/pages/schedule-builder/ReopenScheduleBanner'
import AutoAssignSheet from './AutoAssignSheet'

// Owner: Goda (reqs 75-78). An Advisor or Coordinator picks the lecture, tutorial and
// lab groups for each course in an advising student's draft schedule: choose a
// course to see its groups with seats left and clashes (75), then assign (76),
// change (77) or remove (78) a group. Seats and clashes are checked again on the
// server. Courses are added to the draft elsewhere (Mohy's and Layal's pages).
// Opened at /students/:id/slot-assignment (?course= keeps the chosen course).

const TYPE_COLUMNS = [SLOT_TYPES.LECTURE, SLOT_TYPES.TUTORIAL, SLOT_TYPES.LAB]
const slotName = (slot) => `${SLOT_TYPE_LABELS[slot.slotType]} ${slot.groupNumber}`
const typeName = (type) => SLOT_TYPE_LABELS[type].toLowerCase()

export default function SlotAssignmentPage() {
  const { id } = useParams()
  const { user } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()
  const courseId = searchParams.get('course')
  // The semester chosen in the schedule builder (empty: the current one).
  const termId = searchParams.get('term')
  const params = termId ? { term: termId } : undefined

  const [overview, setOverview] = useState(null)
  const [failed, setFailed] = useState(false)
  // Keyed by course, so another course's groups are never shown while loading.
  const [loadedSlots, setLoadedSlots] = useState({ courseId: null, data: null })
  const [busySlot, setBusySlot] = useState(null)
  const [confirm, setConfirm] = useState(null) // { kind: 'change' | 'remove', slot, current }
  const [weekKey, setWeekKey] = useState(0)
  const [autoOpen, setAutoOpen] = useState(false)
  const [autoKey, setAutoKey] = useState(0)
  const [clearOpen, setClearOpen] = useState(false)
  // A course to take out of the draft from here (Layal), e.g. one auto-assign left out.
  const [removeCourse, setRemoveCourse] = useState(null)

  const loadOverview = useCallback(() => {
    api
      .get(`/slot-assignments/${id}`, { params: termId ? { term: termId } : undefined })
      .then(({ data }) => {
        setOverview(data)
        setFailed(false)
      })
      .catch((error) => {
        toast.error(getErrorMessage(error))
        setFailed(true)
      })
  }, [id, termId])

  const loadCourseSlots = useCallback(() => {
    if (!courseId) return
    api
      .get(`/slot-assignments/${id}/courses/${courseId}/slots`, {
        params: termId ? { term: termId } : undefined,
      })
      .then(({ data }) => setLoadedSlots({ courseId, data }))
      .catch((error) => toast.error(getErrorMessage(error)))
  }, [id, courseId, termId])

  useEffect(() => {
    loadOverview()
  }, [loadOverview])

  useEffect(() => {
    loadCourseSlots()
  }, [loadCourseSlots])

  // After any change: new overview from the server, fresh slot list and week.
  const applied = (data) => {
    setOverview(data)
    loadCourseSlots()
    setWeekKey((value) => value + 1)
  }

  const assign = async (slot) => {
    setBusySlot(slot._id)
    try {
      const { data, message } = await api.post(
        `/slot-assignments/${id}/courses/${courseId}/slots`,
        {
          slots: [slot._id],
        },
        { params },
      )
      toast.success(message)
      applied(data)
    } catch (error) {
      toast.error(getErrorMessage(error))
      loadCourseSlots()
    } finally {
      setBusySlot(null)
    }
  }

  const student = overview?.student
  const breadcrumbs =
    user.role === ROLES.ADVISOR
      ? [{ label: 'Advising students', to: '/advising-students' }]
      : [{ label: 'Students', to: '/students' }]
  if (student) {
    breadcrumbs.push(
      { label: student.fullName, to: `/students/${id}` },
      {
        label: 'Schedule builder',
        to: `/students/${id}/schedule-builder${termId ? `?term=${termId}` : ''}`,
      },
    )
  }

  if (failed && !overview) {
    return (
      <>
        <PageHeader title="Slot assignment" breadcrumbs={breadcrumbs} />
        <div className="rounded-xl border bg-card">
          <EmptyState
            title="This student's slots couldn't be loaded"
            description="Slots can be assigned only for advising students, by their assigned Advisor or a Coordinator."
          />
        </div>
      </>
    )
  }

  if (!overview) {
    return (
      <>
        <PageHeader title="Slot assignment" breadcrumbs={breadcrumbs} />
        <div className="flex flex-col gap-4">
          <Skeleton className="h-40 w-full" />
          <Skeleton className="h-72 w-full" />
        </div>
      </>
    )
  }

  const courseSlots = loadedSlots.courseId === courseId ? loadedSlots.data : null
  const selected = overview.courses.find((item) => item.course._id === courseId)
  const missingCount = overview.courses.reduce((sum, item) => sum + item.missingTypes.length, 0)
  const assignedCount = overview.courses.reduce((sum, item) => sum + item.slots.length, 0)

  return (
    <>
      <PageHeader
        title="Slot assignment"
        breadcrumbs={breadcrumbs}
        meta={
          <>
            <span>{student.fullName}</span>
            <StudentId studentId={student.studentId} />
            <span>{overview.term.label}</span>
            {overview.schedule && (
              <StatusBadge
                status={overview.schedule.status}
                label={SCHEDULE_STATUS_LABELS[overview.schedule.status]}
              />
            )}
          </>
        }
        actions={
          // Disabled rather than hidden; the reason is already on the page (the
          // blocked banner, or "Every course has all its slots").
          overview.schedule &&
          overview.courses.length > 0 && (
            <>
              <Button
                variant="outline"
                disabled={!overview.canEdit || assignedCount === 0}
                onClick={() => setClearOpen(true)}
              >
                Clear all slots
              </Button>
              <Button
                disabled={!overview.canEdit || missingCount === 0}
                onClick={() => {
                  setAutoKey((key) => key + 1)
                  setAutoOpen(true)
                }}
              >
                Auto-assign slots
              </Button>
            </>
          )
        }
      />
      <ScheduleSteps studentId={id} current="groups" termId={overview.term._id} />
      <RecoveryPlanWindow
        studentId={id}
        termId={overview.term._id}
        courseIds={overview.courses.map((item) => item.course._id)}
      />
      <ConfirmDialog
        open={clearOpen}
        onOpenChange={setClearOpen}
        title="Clear all slots?"
        description={`All ${assignedCount} assigned ${assignedCount === 1 ? 'slot' : 'slots'} of ${student.fullName}'s draft are removed and their seats are given back. The courses stay in the draft.`}
        confirmLabel="Clear all slots"
        destructive
        onConfirm={async () => {
          const { data, message } = await api.delete(`/slot-assignments/${id}/slots`, { params })
          toast.success(message)
          applied(data)
        }}
      />
      <ConfirmDialog
        open={removeCourse !== null}
        onOpenChange={(open) => !open && setRemoveCourse(null)}
        title={`Remove ${removeCourse?.code ?? 'course'} from the draft?`}
        description="The course is taken out of the draft and its assigned seats are given back. Any extra-hours request or payment stays on record. You can add it again in Other courses."
        confirmLabel="Remove course"
        destructive
        onConfirm={async () => {
          // Same save as the schedule builder: keep every other non-mandatory course.
          const params = termId ? { term: termId } : undefined
          const { data: draft } = await api.get(`/schedule-builder/students/${id}`, { params })
          const keep = draft.schedule.entries.filter(
            (entry) => String(entry.course._id) !== String(removeCourse._id),
          )
          await api.put(`/schedule-builder/students/${id}/draft`, {
            term: draft.term._id,
            revision: draft.revision,
            optionalOfferingIds: optionalIds(keep),
          })
          toast.success(`${removeCourse.code} removed from the draft`)
          if (courseId === String(removeCourse._id)) setSearchParams(termId ? { term: termId } : {})
          loadOverview()
          setWeekKey((value) => value + 1)
        }}
      />
      <AutoAssignSheet
        open={autoOpen}
        onOpenChange={setAutoOpen}
        requestKey={autoKey}
        studentId={id}
        studentName={student.fullName}
        onApplied={applied}
        termId={termId}
      />

      <div className="flex flex-col gap-8">
        {overview.schedule && overview.schedule.status !== SCHEDULE_STATUS.DRAFT ? (
          <ReopenScheduleBanner
            studentId={id}
            termId={overview.term._id}
            status={overview.schedule.status}
            onReopened={loadOverview}
          />
        ) : (
          overview.blockedReason && (
            <p className="rounded-xl border bg-muted p-4 text-sm text-muted-foreground">
              {overview.blockedReason}.
            </p>
          )
        )}

        {/* Req 58: the student's preferences, where they help most: choosing groups. */}
        <SchedulingPreferences studentId={id} termId={overview.term._id} />

        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-display text-xl">Courses in the draft</h2>
            {overview.courses.length > 0 && (
              <span className="text-sm text-muted-foreground">
                {missingCount === 0
                  ? 'Every course has all its slots'
                  : `${missingCount} ${missingCount === 1 ? 'slot is' : 'slots are'} still missing`}
              </span>
            )}
          </div>
          {overview.courses.length === 0 ? (
            <div className="rounded-xl border bg-card">
              <EmptyState
                title={overview.schedule ? 'No courses in the draft yet' : 'No draft schedule yet'}
                description={
                  overview.schedule
                    ? 'Add courses to the draft first, then choose their slots here.'
                    : `Create a draft schedule for ${student.fullName} in ${overview.term.label} first.`
                }
              />
            </div>
          ) : (
            <div className="rounded-xl border bg-card">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Course</TableHead>
                    {TYPE_COLUMNS.map((type) => (
                      <TableHead key={type}>{SLOT_TYPE_LABELS[type]}</TableHead>
                    ))}
                    <TableHead />
                    {overview.canEdit && <TableHead />}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {overview.courses.map((item) => (
                    <TableRow
                      key={item.course._id}
                      className={cn(item.course._id === courseId && 'bg-muted')}
                    >
                      <TableCell>
                        <span className="font-mono">{item.course.code}</span> {item.course.name}
                        {item.isMandatory && (
                          <StatusBadge label="Mandatory" tone="info" className="ml-2" />
                        )}
                      </TableCell>
                      {TYPE_COLUMNS.map((type) => {
                        const slot = item.slots.find((other) => other.slotType === type)
                        return (
                          <TableCell key={type}>
                            {slot ? (
                              `Group ${slot.groupNumber}`
                            ) : item.requiredTypes.includes(type) ? (
                              <StatusBadge label="Missing" tone="warning" />
                            ) : (
                              <span className="text-muted-foreground">Not needed</span>
                            )}
                          </TableCell>
                        )
                      })}
                      <TableCell className="text-right">
                        <Button
                          size="sm"
                          variant={item.course._id === courseId ? 'default' : 'outline'}
                          onClick={() =>
                            setSearchParams({
                              course: item.course._id,
                              ...(termId ? { term: termId } : {}),
                            })
                          }
                        >
                          {item.course._id === courseId ? 'Selected' : 'Choose slots'}
                        </Button>
                      </TableCell>
                      {/* Own column, so every Choose slots button lines up. */}
                      {overview.canEdit && (
                        <TableCell className="w-px pl-0 text-right">
                          {!item.isMandatory && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setRemoveCourse(item.course)}
                            >
                              Remove
                            </Button>
                          )}
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </section>

        {selected && (
          <section className="flex flex-col gap-4">
            <div className="flex flex-col gap-1">
              <h2 className="font-display text-xl">
                <span className="font-mono">{selected.course.code}</span> groups
              </h2>
              <p className="text-sm text-muted-foreground">
                {selected.offering.instructors.length > 0 &&
                  `${selected.offering.instructors.join(', ')}. `}
                Clashes are checked against every other slot in the student&apos;s week.
              </p>
            </div>
            {!courseSlots ? (
              <Skeleton className="h-64 w-full" />
            ) : (
              courseSlots.groups.map((group) => (
                <SlotTypeTable
                  key={group.slotType}
                  group={group}
                  courseCode={selected.course.code}
                  canEdit={courseSlots.canEdit}
                  blockedReason={courseSlots.blockedReason}
                  busySlot={busySlot}
                  onAssign={assign}
                  onChange={(slot, current) => setConfirm({ kind: 'change', slot, current })}
                  onRemove={(slot) => setConfirm({ kind: 'remove', slot })}
                />
              ))
            )}
          </section>
        )}

        {overview.schedule && (
          <section className="flex flex-col gap-3">
            <h2 className="font-display text-xl">Student&apos;s week</h2>
            <StudentScheduleView studentId={id} termId={overview.term._id} compact key={weekKey} />
          </section>
        )}

        <StepFooter
          back={{ label: 'Back: Other courses', to: stepPath(id, 'other', overview.term._id) }}
          next={{
            label: 'Next: Student review',
            to: stepPath(id, 'review', overview.term._id),
          }}
        >
          {missingCount > 0 && (
            <p className="max-w-xs text-sm text-muted-foreground">
              {missingCount} {missingCount === 1 ? 'slot is' : 'slots are'} still missing. You can
              still review, but the student can&apos;t get the schedule yet.
            </p>
          )}
        </StepFooter>
      </div>

      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(next) => !next && setConfirm(null)}
        title={
          confirm?.kind === 'change'
            ? `Change to ${confirm && slotName(confirm.slot)}?`
            : `Remove ${confirm && slotName(confirm.slot)}?`
        }
        description={
          confirm?.kind === 'change'
            ? `${student.fullName} moves from ${slotName(confirm.current)} to ${slotName(confirm.slot)} in ${selected?.course.code} (${confirm.slot.meetings.map(describeMeeting).join('; ')}). The seat in ${slotName(confirm.current)} is given back.`
            : confirm
              ? `${selected?.course.code} will have no ${typeName(confirm.slot.slotType)} until you assign one again. The seat is given back.`
              : ''
        }
        confirmLabel={confirm?.kind === 'change' ? 'Change slot' : 'Remove slot'}
        destructive={confirm?.kind === 'remove'}
        successMessage={
          confirm?.kind === 'change'
            ? `Changed to ${confirm && slotName(confirm.slot)}`
            : `${confirm && slotName(confirm.slot)} removed`
        }
        onConfirm={async () => {
          const base = `/slot-assignments/${id}/courses/${courseId}/slots`
          try {
            const { data } =
              confirm.kind === 'change'
                ? await api.patch(
                    `${base}/${confirm.current._id}`,
                    {
                      replacementSlot: confirm.slot._id,
                    },
                    { params },
                  )
                : await api.delete(`${base}/${confirm.slot._id}`, { params })
            applied(data)
          } catch (error) {
            loadCourseSlots()
            throw error
          }
        }}
      />
    </>
  )
}

// One slot type's groups (req 75) with the action each row allows (76-78).
function SlotTypeTable({
  group,
  courseCode,
  canEdit,
  blockedReason,
  busySlot,
  onAssign,
  onChange,
  onRemove,
}) {
  const current = group.slots.find((slot) => slot.assigned)
  const label = SLOT_TYPE_LABELS[group.slotType]

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline gap-2">
        <h3 className="font-display text-lg">{label} groups</h3>
        {!group.required ? (
          <span className="text-sm text-muted-foreground">
            {courseCode} has no {typeName(group.slotType)} hours
          </span>
        ) : current ? (
          <StatusBadge label={`${slotName(current)} assigned`} tone="success" />
        ) : (
          <StatusBadge label={`No ${typeName(group.slotType)} yet`} tone="warning" />
        )}
      </div>
      {group.slots.length === 0 ? (
        <div className="rounded-xl border bg-card">
          <EmptyState
            title={`No ${typeName(group.slotType)} groups`}
            description={`${courseCode} has no ${typeName(group.slotType)} groups this term.`}
          />
        </div>
      ) : (
        <div className="rounded-xl border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Group</TableHead>
                <TableHead>Lecture group</TableHead>
                <TableHead>Meetings</TableHead>
                <TableHead>Seats left</TableHead>
                <TableHead>Clashes</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {group.slots.map((slot) => {
                // Why this row's action isn't allowed, shown instead of hiding it.
                const reason = !canEdit
                  ? blockedReason
                  : !group.required
                    ? 'Not needed for this course'
                    : slot.assigned
                      ? null
                      : slot.seatsLeft === 0
                        ? 'No seats left'
                        : slot.clashes.length > 0
                          ? 'Clashes with the week'
                          : slot.groupConflict
                return (
                  <TableRow key={slot._id} className={cn(slot.assigned && 'bg-muted')}>
                    <TableCell className="font-medium">{slotName(slot)}</TableCell>
                    <TableCell>{slot.lectureGroup ?? '–'}</TableCell>
                    <TableCell>
                      {slot.meetings.map((meeting, index) => (
                        <div key={index}>{describeMeeting(meeting)}</div>
                      ))}
                    </TableCell>
                    <TableCell>
                      <span className={cn(slot.seatsLeft === 0 && 'text-danger-foreground')}>
                        {slot.seatsLeft} of {slot.maxCapacity}
                      </span>
                    </TableCell>
                    <TableCell>
                      {slot.assigned ? (
                        <span className="text-muted-foreground">–</span>
                      ) : slot.clashes.length === 0 ? (
                        <StatusBadge label="No clash" tone="success" />
                      ) : (
                        slot.clashes.map((clash, index) => (
                          <div key={index} className="text-sm">
                            <span className="font-mono">{clash.courseCode}</span>{' '}
                            {typeName(clash.slotType)} {clash.groupNumber}, {DAY_LABELS[clash.day]}{' '}
                            {formatTimeRange(clash.startTime, clash.endTime)}
                          </div>
                        ))
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex flex-col items-end gap-1">
                        {slot.assigned ? (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={!canEdit}
                            onClick={() => onRemove(slot)}
                          >
                            Remove
                          </Button>
                        ) : current ? (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={Boolean(reason)}
                            onClick={() => onChange(slot, current)}
                          >
                            Change to this
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            disabled={Boolean(reason) || busySlot !== null}
                            onClick={() => onAssign(slot)}
                          >
                            {busySlot === slot._id ? 'Assigning…' : 'Assign'}
                          </Button>
                        )}
                        {reason && !slot.assigned && (
                          <span className="text-xs text-muted-foreground">{reason}</span>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  )
}
