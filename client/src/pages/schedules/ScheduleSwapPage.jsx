import { useCallback, useEffect, useState } from 'react'
import { CalendarX, Inbox, Repeat } from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'
import ConfirmDialog from '@/components/ConfirmDialog'
import DataTable from '@/components/DataTable'
import EmptyState from '@/components/EmptyState'
import PageHeader from '@/components/PageHeader'
import StatusBadge from '@/components/StatusBadge'
import WeekCalendar from '@/components/WeekCalendar'
import FormDialog from '@/components/form/FormDialog'
import FormField from '@/components/form/FormField'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { DAY_LABELS, SWAP_REQUEST_STATUS, SWAP_REQUEST_STATUS_LABELS } from '@/constants'
import api, { getErrorMessage } from '@/lib/api'
import { daysOff, formatDate, toCalendarSlots } from './schedule-helpers'

// Owner: Goda (reqs 34-39). Whole-schedule swaps for normal students:
// - Compare groups: groups with exactly the student's courses, and asking to swap (34, 35)
// - Open requests: other students' requests the student can complete (36, 37)
// - My requests: what the student asked for or completed, and withdrawing (38, 39)

const STATUS_TONES = {
  [SWAP_REQUEST_STATUS.OPEN]: 'warning',
  [SWAP_REQUEST_STATUS.COMPLETED]: 'success',
  [SWAP_REQUEST_STATUS.WITHDRAWN]: 'neutral',
  [SWAP_REQUEST_STATUS.EXPIRED]: 'neutral',
}

const SwapStatus = ({ status }) => (
  <StatusBadge label={SWAP_REQUEST_STATUS_LABELS[status]} tone={STATUS_TONES[status]} />
)

const groupList = (groups) => groups.map((group) => `group ${group}`).join(', ')

const requestSchema = z.object({
  desiredGroups: z.array(z.number()).min(1, 'Choose at least one group'),
})

export default function ScheduleSwapPage() {
  const [groups, setGroups] = useState(null)
  const [open, setOpen] = useState(null)
  const [mine, setMine] = useState(null)
  const [failed, setFailed] = useState(false)
  const [requesting, setRequesting] = useState(false)
  const [completing, setCompleting] = useState(null)
  const [withdrawing, setWithdrawing] = useState(null)

  const load = useCallback(() => {
    Promise.all([
      api.get('/schedules/me/swap-groups'),
      api.get('/swap-requests/open'),
      api.get('/swap-requests/mine'),
    ])
      .then(([groupsRes, openRes, mineRes]) => {
        setGroups(groupsRes.data)
        setOpen(openRes.data)
        setMine(mineRes.data)
      })
      .catch((error) => {
        toast.error(getErrorMessage(error))
        setFailed(true)
      })
  }, [])

  useEffect(() => {
    load()
  }, [load])

  const loading = !groups && !failed
  const current = groups?.current
  const term = groups?.term
  const deadlinePassed = term?.swapDeadline && new Date() > new Date(term.swapDeadline)
  const openOwn = mine?.find(
    (request) => request.role === 'submitted' && request.status === SWAP_REQUEST_STATUS.OPEN,
  )

  // Why the student can't ask for a swap right now, if they can't (shown, not hidden).
  const blockedReason = !groups?.eligible
    ? 'Your schedule is not processed yet'
    : groups.groups.length === 0
      ? 'No other group has exactly your courses'
      : deadlinePassed
        ? 'The swap deadline has passed'
        : openOwn
          ? 'You already have an open request. Withdraw it to make a new one'
          : null

  return (
    <>
      <PageHeader
        title="Schedule swap"
        meta={
          term && (
            <>
              <span>{term.label}</span>
              {current?.studyGroup != null && <span>You are in group {current.studyGroup}</span>}
              {term.swapDeadline && <span>Swap deadline {formatDate(term.swapDeadline)}</span>}
            </>
          )
        }
        actions={
          groups && (
            <div className="flex flex-col items-end gap-1">
              <Button onClick={() => setRequesting(true)} disabled={Boolean(blockedReason)}>
                <Repeat aria-hidden="true" />
                Request a swap
              </Button>
              {blockedReason && (
                <span className="text-xs text-muted-foreground">{blockedReason}</span>
              )}
            </div>
          )
        }
      />

      {loading && <Skeleton className="h-96 w-full" />}

      {failed && (
        <div className="rounded-xl border bg-card">
          <EmptyState
            title="Swap details couldn't be loaded"
            description="Check your connection and refresh the page."
          />
        </div>
      )}

      {groups && (
        <Tabs defaultValue="compare">
          <TabsList>
            <TabsTrigger value="compare">Compare groups</TabsTrigger>
            <TabsTrigger value="open">Open requests ({open?.requests.length ?? 0})</TabsTrigger>
            <TabsTrigger value="mine">My requests ({mine?.length ?? 0})</TabsTrigger>
          </TabsList>

          <TabsContent value="compare" className="pt-4">
            <CompareGroups data={groups} />
          </TabsContent>

          <TabsContent value="open" className="pt-4">
            <OpenRequests data={open} deadlinePassed={deadlinePassed} onComplete={setCompleting} />
          </TabsContent>

          <TabsContent value="mine" className="pt-4">
            <MyRequests requests={mine ?? []} onWithdraw={setWithdrawing} />
          </TabsContent>
        </Tabs>
      )}

      {groups?.eligible && (
        <FormDialog
          open={requesting}
          onOpenChange={setRequesting}
          title="Request a swap"
          description={`Your current group (${current.studyGroup}) and schedule come from your processed schedule. Choose every group you would accept; a student from any of them can complete the swap.`}
          schema={requestSchema}
          defaultValues={{ desiredGroups: [] }}
          submitLabel="Submit request"
          successMessage="Swap request submitted"
          onSubmit={async (values) => {
            await api.post('/swap-requests', values)
            load()
          }}
        >
          {(form) => (
            <FormField form={form} name="desiredGroups" label="Groups you want">
              {(field) => (
                <div className="flex flex-col gap-2" id={field.id}>
                  {groups.groups.map((group) => {
                    const id = `desired-${group.studyGroup}`
                    const checked = field.value.includes(group.studyGroup)
                    return (
                      <div key={group.templateId} className="flex items-center gap-2">
                        <Checkbox
                          id={id}
                          checked={checked}
                          onCheckedChange={(next) =>
                            field.onChange(
                              next
                                ? [...field.value, group.studyGroup].sort((a, b) => a - b)
                                : field.value.filter((value) => value !== group.studyGroup),
                            )
                          }
                        />
                        <Label htmlFor={id} className="font-normal">
                          Group {group.studyGroup}
                        </Label>
                      </div>
                    )
                  })}
                </div>
              )}
            </FormField>
          )}
        </FormDialog>
      )}

      <ConfirmDialog
        open={Boolean(completing)}
        onOpenChange={(next) => !next && setCompleting(null)}
        title={completing ? `Swap into group ${completing.currentGroup}?` : ''}
        description={
          completing &&
          `You move to group ${completing.currentGroup} and take its whole schedule, and the other student moves into your group ${open?.myGroup}. Your courses stay the same. This can't be undone.`
        }
        confirmLabel="Complete swap"
        onConfirm={async () => {
          const { message } = await api.post(`/swap-requests/${completing._id}/complete`)
          toast.success(message)
          load()
        }}
      />

      <ConfirmDialog
        open={Boolean(withdrawing)}
        onOpenChange={(next) => !next && setWithdrawing(null)}
        title="Withdraw this swap request?"
        description={
          withdrawing &&
          `Students in ${groupList(withdrawing.desiredGroups)} will no longer see it. You stay in group ${withdrawing.currentGroup}.`
        }
        confirmLabel="Withdraw request"
        destructive
        successMessage="Swap request withdrawn"
        onConfirm={async () => {
          await api.patch(`/swap-requests/${withdrawing._id}/withdraw`)
          load()
        }}
      />
    </>
  )
}

// Req 34: groups with exactly the student's courses next to the student's own.
function CompareGroups({ data }) {
  if (!data.eligible) {
    return (
      <div className="rounded-xl border bg-card">
        <EmptyState
          icon={CalendarX}
          title="No final schedule yet"
          description={`You can compare swap groups once your ${data.term.label} schedule is processed.`}
        />
      </div>
    )
  }
  if (data.groups.length === 0) {
    return (
      <div className="rounded-xl border bg-card">
        <EmptyState
          icon={Repeat}
          title="No other group has exactly your courses"
          description="A whole-schedule swap is only possible into a group with the same courses as yours, with nothing extra or missing."
        />
      </div>
    )
  }
  const current = data.current
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        {data.groups.length === 1 ? 'This group has' : 'These groups have'} exactly your courses, so
        a whole-schedule swap into {data.groups.length === 1 ? 'it' : 'any of them'} keeps the same
        subjects. Compare their weeks with yours.
      </p>
      <Tabs defaultValue={`group-${data.groups[0].studyGroup}`}>
        <TabsList>
          <TabsTrigger value="mine">Your group ({current.studyGroup ?? '–'})</TabsTrigger>
          {data.groups.map((group) => (
            <TabsTrigger key={group.templateId} value={`group-${group.studyGroup}`}>
              Group {group.studyGroup}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="mine" className="pt-4">
          <GroupWeek schedule={current} caption="Your current group's weekly schedule" />
        </TabsContent>
        {data.groups.map((group) => (
          <TabsContent key={group.templateId} value={`group-${group.studyGroup}`} className="pt-4">
            <GroupWeek schedule={group} caption={`Group ${group.studyGroup} weekly schedule`} />
          </TabsContent>
        ))}
      </Tabs>
    </div>
  )
}

// Reqs 36, 37: requests that want the student's group, from students with exactly
// the same courses. Who asked is never shown.
function OpenRequests({ data, deadlinePassed, onComplete }) {
  if (!data?.eligible) {
    return (
      <div className="rounded-xl border bg-card">
        <EmptyState
          icon={CalendarX}
          title="No final schedule yet"
          description="Open swap requests appear here once your schedule is processed."
        />
      </div>
    )
  }
  if (data.requests.length === 0) {
    return (
      <div className="rounded-xl border bg-card">
        <EmptyState
          icon={Inbox}
          title="No open requests for your group"
          description={`When a student with exactly your courses asks to move into group ${data.myGroup}, their request appears here.`}
        />
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-6">
      {data.requests.map((request) => (
        <section key={request._id} className="flex flex-col gap-4 rounded-xl border bg-card p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex flex-col gap-1">
              <h2 className="font-display text-xl">A student in group {request.currentGroup}</h2>
              <p className="text-sm text-muted-foreground">
                Wants {groupList(request.desiredGroups)} · asked {formatDate(request.createdAt)}
              </p>
            </div>
            <div className="flex flex-col items-end gap-1">
              <Button onClick={() => onComplete(request)} disabled={deadlinePassed}>
                Swap into group {request.currentGroup}
              </Button>
              {deadlinePassed && (
                <span className="text-xs text-muted-foreground">The swap deadline has passed</span>
              )}
            </div>
          </div>
          <GroupWeek
            schedule={request.schedule}
            caption={`Group ${request.currentGroup} schedule you would take`}
          />
        </section>
      ))}
    </div>
  )
}

// Reqs 38, 39: the student's own requests and the ones they completed.
function MyRequests({ requests, onWithdraw }) {
  const columns = [
    {
      accessorKey: 'createdAt',
      header: 'Asked on',
      cell: ({ getValue }) => formatDate(getValue()),
    },
    {
      id: 'term',
      accessorFn: (request) => request.term?.label ?? '',
      header: 'Term',
    },
    {
      id: 'kind',
      accessorFn: (request) =>
        request.role === 'submitted' ? 'Your request' : "Another student's request",
      header: 'Request',
    },
    {
      id: 'groups',
      accessorFn: (request) =>
        request.role === 'submitted'
          ? `Group ${request.currentGroup} to ${groupList(request.desiredGroups)}`
          : `Group ${request.swappedGroup} to group ${request.currentGroup}`,
      header: 'Groups',
    },
    {
      accessorKey: 'status',
      header: 'Status',
      cell: ({ getValue }) => <SwapStatus status={getValue()} />,
    },
    {
      id: 'result',
      accessorFn: (request) =>
        request.status !== SWAP_REQUEST_STATUS.COMPLETED
          ? ''
          : request.role === 'submitted'
            ? `You moved to group ${request.swappedGroup}`
            : `You moved to group ${request.currentGroup}`,
      header: 'Result',
    },
    {
      id: 'actions',
      header: '',
      enableSorting: false,
      cell: ({ row }) =>
        row.original.canWithdraw ? (
          <Button
            variant="outline"
            size="sm"
            onClick={(event) => {
              event.stopPropagation()
              onWithdraw(row.original)
            }}
          >
            Withdraw
          </Button>
        ) : null,
    },
  ]
  return (
    <DataTable
      columns={columns}
      data={requests}
      searchPlaceholder="Search by group or term"
      filters={[
        {
          column: 'status',
          label: 'Status',
          options: Object.values(SWAP_REQUEST_STATUS).map((value) => ({
            value,
            label: SWAP_REQUEST_STATUS_LABELS[value],
          })),
        },
      ]}
      emptyState={{
        title: 'No swap requests yet',
        description: 'Requests you make or complete appear here with their status.',
      }}
    />
  )
}

function GroupWeek({ schedule, caption }) {
  const off = daysOff(schedule)
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        Days off: {off.length ? off.map((day) => DAY_LABELS[day]).join(', ') : 'none'}
      </p>
      <WeekCalendar slots={toCalendarSlots(schedule)} caption={caption} />
    </div>
  )
}
