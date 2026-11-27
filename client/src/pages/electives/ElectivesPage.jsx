import { useEffect, useState } from 'react'
import { ArrowDown, ArrowUp, Loader2, Plus, X } from 'lucide-react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import ConfirmDialog from '@/components/ConfirmDialog'
import EmptyState from '@/components/EmptyState'
import PageHeader from '@/components/PageHeader'
import StatusBadge from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { ELECTIVE_STATUS, ELECTIVE_STATUS_LABELS, SLOT_TYPE_LABELS } from '@/constants'
import api, { getErrorMessage } from '@/lib/api'
import { describeMeeting } from '@/pages/schedules/schedule-helpers'

// Owner: Goda. Normal students in semesters 9-10 rank the electives open to them;
// the coordinator's assignment then gives them 2 (by GPA, then name), skipping
// electives that are full or clash with their week.

const STATUS_TONES = {
  [ELECTIVE_STATUS.ASSIGNED]: 'success',
  [ELECTIVE_STATUS.PARTIAL]: 'warning',
  [ELECTIVE_STATUS.UNASSIGNED]: 'danger',
}

export default function ElectivesPage() {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)

  useEffect(() => {
    api
      .get('/electives/me')
      .then((response) => setData(response.data))
      .catch((err) => setError(getErrorMessage(err, 'Could not load electives')))
  }, [reload])

  const header = (
    <PageHeader title="Electives" meta={data?.term && <span>{data.term.label}</span>} />
  )

  if (error) {
    return (
      <>
        {header}
        <EmptyState title="Electives could not be loaded" description={error} />
      </>
    )
  }
  if (!data) {
    return (
      <>
        {header}
        <Skeleton className="h-64 w-full" />
      </>
    )
  }
  if (!data.eligible) {
    return (
      <>
        {header}
        <EmptyState title="No electives to choose" description={data.reason} />
      </>
    )
  }

  const status = data.preference?.status
  return (
    <>
      {header}
      {status && status !== ELECTIVE_STATUS.PENDING ? (
        <AssignedElectives data={data} />
      ) : (
        <RankElectives
          key={data.preference?.updatedAt ?? 'new'}
          data={data}
          onSaved={() => setReload((value) => value + 1)}
        />
      )}
    </>
  )
}

function RankElectives({ data, onSaved }) {
  const [ranking, setRanking] = useState(() => data.preference?.choices.map((c) => c._id) ?? [])
  const [saving, setSaving] = useState(false)
  // The elective waiting for "Remove" to be confirmed.
  const [removing, setRemoving] = useState(null)
  const byId = new Map(data.electives.map((elective) => [elective._id, elective]))
  const minimum = Math.min(data.needed, data.electives.length)
  const unranked = data.electives.filter((elective) => !ranking.includes(elective._id))

  const move = (index, step) => {
    const next = [...ranking]
    ;[next[index], next[index + step]] = [next[index + step], next[index]]
    setRanking(next)
  }

  const save = async () => {
    setSaving(true)
    try {
      const { message } = await api.put('/electives/me', { choices: ranking })
      toast.success(message)
      onSaved()
    } catch (err) {
      toast.error(getErrorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  if (data.electives.length === 0) {
    return (
      <EmptyState
        title="No electives are open to you yet"
        description="Electives appear here once they are published for your major and semester."
      />
    )
  }

  return (
    <div className="flex flex-col gap-6">
      <p className="max-w-3xl text-sm text-muted-foreground">
        Rank the electives you'd like, your favourite first. You will get {data.needed} of them:
        students are placed in order of GPA, and if an elective is full or clashes with your week
        you get your next choice, so ranking more than {data.needed} helps.
        {!data.hasGroup && ' You get your electives once you are in a study group.'}
      </p>

      <section aria-labelledby="ranking-title" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 id="ranking-title" className="text-lg font-semibold">
            Your ranking
          </h2>
          {data.preference && <StatusBadge label="Saved, waiting for assignment" tone="info" />}
        </div>
        {ranking.length === 0 ? (
          <p className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
            Add electives from the list below.
          </p>
        ) : (
          <ol className="flex flex-col gap-2">
            {ranking.map((id, index) => {
              const elective = byId.get(id)
              if (!elective) return null
              return (
                <li
                  key={id}
                  className="flex items-center gap-3 rounded-lg border bg-card px-4 py-3"
                >
                  <span className="w-6 font-display text-xl font-semibold">{index + 1}</span>
                  <div className="flex min-w-0 flex-1 flex-col">
                    <span className="font-mono text-sm">{elective.course.code}</span>
                    <span className="truncate text-sm text-muted-foreground">
                      {elective.course.name}
                    </span>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    disabled={index === 0}
                    onClick={() => move(index, -1)}
                    aria-label={`Move ${elective.course.code} up`}
                  >
                    <ArrowUp aria-hidden="true" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    disabled={index === ranking.length - 1}
                    onClick={() => move(index, 1)}
                    aria-label={`Move ${elective.course.code} down`}
                  >
                    <ArrowDown aria-hidden="true" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => setRemoving(elective)}
                    aria-label={`Remove ${elective.course.code}`}
                  >
                    <X aria-hidden="true" />
                  </Button>
                </li>
              )
            })}
          </ol>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={save} disabled={saving || ranking.length < minimum}>
            {saving && <Loader2 className="animate-spin" aria-hidden="true" />}
            Save ranking
          </Button>
          {ranking.length < minimum && (
            <span className="text-sm text-muted-foreground">
              Rank at least {minimum} electives to save.
            </span>
          )}
        </div>
      </section>

      {unranked.length > 0 && (
        <section aria-labelledby="available-title" className="flex flex-col gap-3">
          <h2 id="available-title" className="text-lg font-semibold">
            Electives open to you
          </h2>
          <ul className="grid gap-2 sm:grid-cols-2">
            {unranked.map((elective) => (
              <li
                key={elective._id}
                className="flex items-center gap-3 rounded-lg border bg-card px-4 py-3"
              >
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="font-mono text-sm">{elective.course.code}</span>
                  <span className="truncate text-sm">{elective.course.name}</span>
                  <span className="text-xs text-muted-foreground">
                    {elective.course.creditHours} credit hours ·{' '}
                    {elective.seatsLeft > 0
                      ? `${elective.seatsLeft} ${elective.seatsLeft === 1 ? 'seat' : 'seats'} left`
                      : 'Full'}
                  </span>
                </div>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setRanking([...ranking, elective._id])}
                  aria-label={`Add ${elective.course.code} to your ranking`}
                >
                  <Plus aria-hidden="true" />
                  Add
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <ConfirmDialog
        open={Boolean(removing)}
        onOpenChange={(open) => {
          if (!open) setRemoving(null)
        }}
        title={`Remove ${removing?.course.code ?? 'this elective'} from your ranking?`}
        description="It goes back to the list of electives below. Save your ranking to keep the change."
        confirmLabel="Remove"
        destructive
        onConfirm={() => setRanking(ranking.filter((other) => other !== removing._id))}
      />
    </div>
  )
}

function AssignedElectives({ data }) {
  const { status, choices } = data.preference
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <StatusBadge label={ELECTIVE_STATUS_LABELS[status]} tone={STATUS_TONES[status]} />
        {data.assigned.length > 0 && (
          <Button asChild variant="outline" size="sm">
            <Link to="/my-schedule">See them in your schedule</Link>
          </Button>
        )}
      </div>
      {status !== ELECTIVE_STATUS.ASSIGNED && (
        <p className="max-w-3xl text-sm text-muted-foreground">
          Your other choices were full or clashed with your week. Contact the coordinator about the
          remaining elective.
        </p>
      )}
      {data.assigned.length > 0 && (
        <ul className="grid gap-3 sm:grid-cols-2">
          {data.assigned.map((entry) => (
            <li
              key={entry.course._id}
              className="flex flex-col gap-2 rounded-xl border bg-card p-4"
            >
              <div>
                <span className="font-mono text-sm">{entry.course.code}</span>
                <span className="block font-medium">{entry.course.name}</span>
              </div>
              <ul className="flex flex-col gap-1 text-sm text-muted-foreground">
                {entry.slots.flatMap((slot) =>
                  slot.meetings.map((meeting, index) => (
                    <li key={`${slot._id}-${index}`}>
                      {SLOT_TYPE_LABELS[slot.slotType]} {slot.groupNumber}:{' '}
                      {describeMeeting(meeting)}
                    </li>
                  )),
                )}
              </ul>
            </li>
          ))}
        </ul>
      )}
      <section className="flex flex-col gap-2">
        <h2 className="text-lg font-semibold">Your ranking</h2>
        <ol className="list-decimal pl-6 text-sm text-muted-foreground">
          {choices.map((choice) => (
            <li key={choice._id}>
              <span className="font-mono">{choice.course.code}</span> {choice.course.name}
            </li>
          ))}
        </ol>
      </section>
    </div>
  )
}
