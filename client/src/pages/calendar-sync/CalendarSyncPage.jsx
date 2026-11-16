import { useCallback, useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { CalendarSync } from 'lucide-react'
import { toast } from 'sonner'
import ConfirmDialog from '@/components/ConfirmDialog'
import DataTable from '@/components/DataTable'
import EmptyState from '@/components/EmptyState'
import PageHeader from '@/components/PageHeader'
import StatusBadge from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import api, { getErrorMessage } from '@/lib/api'

// Owner: Goda (req 116). Connect Google Calendar with Google's own sign-in (this app
// never sees the Google password) and copy the processed schedule into it as weekly
// events in Cairo time.

const CALLBACK_MESSAGES = {
  denied: 'Google Calendar was not connected: access was not allowed',
  session: 'Google Calendar was not connected: your session changed. Log in and try again',
  scope: 'Google Calendar was not connected: allow access to calendar events and try again',
  failed: 'Google Calendar could not be connected. Try again',
}

const formatDate = (value) =>
  value ? new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium' }).format(new Date(value)) : '—'
const formatDateTime = (value) =>
  value
    ? new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(
        new Date(value),
      )
    : '—'

const columns = [
  {
    accessorKey: 'courseCode',
    header: 'Course',
    cell: ({ row }) => (
      <span>
        <span className="font-mono">{row.original.courseCode}</span> {row.original.courseName}
      </span>
    ),
  },
  { accessorKey: 'slot', header: 'Slot' },
  { accessorKey: 'time', header: 'Time' },
  { accessorKey: 'room', header: 'Room' },
  {
    id: 'instructors',
    accessorFn: (event) => event.instructors.join(', '),
    header: 'Instructor',
    cell: ({ getValue }) => getValue() || '—',
  },
  {
    accessorKey: 'firstDate',
    header: 'First class',
    cell: ({ getValue }) => formatDate(getValue()),
  },
]

function Detail({ label, children }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  )
}

export default function CalendarSyncPage() {
  const [status, setStatus] = useState(null)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(null)
  const [confirmDisconnect, setConfirmDisconnect] = useState(false)
  const [params, setParams] = useSearchParams()

  const fetchStatus = useCallback(
    () =>
      api.get('/calendar-sync').then(
        ({ data }) => ({ data }),
        (error) => {
          toast.error(getErrorMessage(error, 'Could not load calendar sync'))
          return { data: null }
        },
      ),
    [],
  )

  const load = useCallback(async () => {
    const { data } = await fetchStatus()
    setStatus((current) => data ?? current)
    setFailed(!data)
  }, [fetchStatus])

  useEffect(() => {
    let active = true
    fetchStatus().then(({ data }) => {
      if (!active) return
      setStatus(data)
      setFailed(!data)
    })
    return () => {
      active = false
    }
  }, [fetchStatus])

  // Google sends the student back with ?connected=1 or ?error=<code>.
  useEffect(() => {
    const error = params.get('error')
    if (!params.get('connected') && !error) return
    if (error) toast.error(CALLBACK_MESSAGES[error] ?? CALLBACK_MESSAGES.failed)
    else toast.success('Google Calendar connected. Sync your schedule to add the events')
    setParams({}, { replace: true })
  }, [params, setParams])

  async function connect() {
    setBusy('connect')
    try {
      const { data } = await api.get('/calendar-sync/google/connect')
      window.location.assign(data.url)
    } catch (error) {
      toast.error(getErrorMessage(error))
      setBusy(null)
    }
  }

  async function sync() {
    setBusy('sync')
    try {
      const { message } = await api.post('/calendar-sync/sync')
      toast.success(message)
    } catch (error) {
      toast.error(getErrorMessage(error))
    } finally {
      setBusy(null)
      load()
    }
  }

  const header = <PageHeader title="Calendar sync" meta={status?.term?.label} />

  if (!status) {
    return (
      <>
        {header}
        {failed ? (
          <div className="rounded-xl border bg-card">
            <EmptyState
              title="Could not load calendar sync"
              description="Check your connection and try again."
              action={<Button onClick={load}>Try again</Button>}
            />
          </div>
        ) : (
          <div className="flex flex-col gap-6">
            <Skeleton className="h-32 w-full" />
            <Skeleton className="h-64 w-full" />
          </div>
        )}
      </>
    )
  }

  if (!status.configured) {
    return (
      <>
        {header}
        <div className="rounded-xl border bg-card">
          <EmptyState
            icon={CalendarSync}
            title="Calendar sync isn't set up yet"
            description="The server has no Google Calendar connection configured. Ask an administrator."
          />
        </div>
      </>
    )
  }

  const { connection } = status
  return (
    <>
      <PageHeader
        title="Calendar sync"
        meta={status.term?.label}
        actions={
          connection ? (
            <>
              <Button variant="outline" onClick={() => setConfirmDisconnect(true)}>
                Disconnect
              </Button>
              <Button disabled={!status.canSync || busy === 'sync'} onClick={sync}>
                {busy === 'sync' ? 'Syncing…' : 'Sync now'}
              </Button>
            </>
          ) : (
            <Button disabled={busy === 'connect'} onClick={connect}>
              Connect Google Calendar
            </Button>
          )
        }
      />

      <div className="flex flex-col gap-8">
        <section className="flex flex-col gap-4 rounded-xl border bg-card p-5">
          {connection ? (
            <dl className="grid gap-4 sm:grid-cols-4">
              <Detail label="Google account">{connection.accountEmail ?? '—'}</Detail>
              <Detail label="Connected">{formatDate(connection.connectedAt)}</Detail>
              <Detail label="Last synced">{formatDateTime(connection.lastSyncedAt)}</Detail>
              <Detail label="Events in your calendar">
                {connection.lastSyncedAt ? (
                  <StatusBadge
                    label={`${connection.syncedEventCount} weekly ${connection.syncedEventCount === 1 ? 'event' : 'events'}`}
                    tone={connection.syncedThisTerm ? 'success' : 'warning'}
                  />
                ) : (
                  'Not synced yet'
                )}
              </Detail>
            </dl>
          ) : (
            <p className="text-sm text-muted-foreground">
              Connect your Google Calendar to add your processed schedule as weekly events in Cairo
              time. You sign in on Google&apos;s own page; this app never sees your Google password,
              and you can disconnect at any time.
            </p>
          )}
          {status.blockedReason && connection && (
            <p className="text-sm text-muted-foreground">{status.blockedReason}.</p>
          )}
          {connection && status.canSync && (
            <p className="text-sm text-muted-foreground">
              Syncing replaces the events from your last sync, so run it again after your schedule
              changes.
            </p>
          )}
        </section>

        <section className="flex flex-col gap-4">
          <div>
            <h2 className="text-lg font-semibold">What will be synced</h2>
            <p className="text-sm text-muted-foreground">
              {status.term
                ? `Each class repeats until the last teaching day, ${formatDate(status.term.teachingEnd)}.`
                : 'No term is set up yet.'}
            </p>
          </div>
          <DataTable
            columns={columns}
            data={status.events}
            searchable={false}
            emptyState={{
              title: 'Nothing to sync',
              description:
                status.events.length === 0 && connection
                  ? status.blockedReason
                  : "Your processed schedule's classes appear here.",
            }}
          />
        </section>
      </div>

      <ConfirmDialog
        open={confirmDisconnect}
        onOpenChange={setConfirmDisconnect}
        title="Disconnect Google Calendar?"
        description={
          connection?.syncedEventCount
            ? `The ${connection.syncedEventCount} events this app added will be removed from your calendar, and its access will be revoked.`
            : "This app's access to your calendar will be revoked."
        }
        confirmLabel="Disconnect"
        destructive
        onConfirm={async () => {
          const { message } = await api.delete('/calendar-sync')
          toast.success(message)
          await load()
        }}
      />
    </>
  )
}
