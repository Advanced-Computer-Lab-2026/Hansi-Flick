import StudentId from '@/components/StudentId'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import ConfirmDialog from '@/components/ConfirmDialog'
import StatusBadge from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { ELECTIVE_STATUS, ELECTIVE_STATUS_LABELS } from '@/constants'
import api, { getErrorMessage } from '@/lib/api'

// Owner: Goda. Who ranked electives this term, and the assignment: students in
// order of GPA (then name) get their first 2 choices that have seats and fit.

const TONES = {
  [ELECTIVE_STATUS.PENDING]: 'info',
  [ELECTIVE_STATUS.ASSIGNED]: 'success',
  [ELECTIVE_STATUS.PARTIAL]: 'warning',
  [ELECTIVE_STATUS.UNASSIGNED]: 'danger',
}

export default function ElectivesDialog({ open, onOpenChange, term, termLabel }) {
  const [overview, setOverview] = useState(null)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const [confirm, setConfirm] = useState(false)

  useEffect(() => {
    if (!open || !term) return
    api
      .get('/electives/overview', { params: { term } })
      .then(({ data }) => setOverview(data))
      .catch((err) => setError(getErrorMessage(err, 'Could not load electives')))
  }, [open, term, reload])

  const totals = overview?.totals
  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle className="font-display text-2xl">Electives · {termLabel}</DialogTitle>
            <DialogDescription>
              Normal students in semesters 9 and 10 rank electives. Assigning goes through them by
              GPA (best first), then name, and gives each their first 2 choices that have seats and
              fit their week.
            </DialogDescription>
          </DialogHeader>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : !overview ? (
            <Skeleton className="h-48 w-full" />
          ) : (
            <div className="flex flex-col gap-4">
              <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[
                  ['Students', totals.students],
                  ['Ranked, waiting', totals.pending],
                  ['Got both', totals.assigned],
                  ['Got one or none', totals.partial + totals.unassigned],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-lg border bg-card px-3 py-2">
                    <dt className="text-xs text-muted-foreground">{label}</dt>
                    <dd className="font-display text-2xl font-semibold">{value}</dd>
                  </div>
                ))}
              </dl>
              <div className="max-h-80 overflow-auto rounded-lg border">
                <table className="w-full text-sm">
                  <caption className="sr-only">Students and their electives</caption>
                  <thead className="sticky top-0 bg-card text-left text-xs text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 font-medium">Student</th>
                      <th className="px-3 py-2 font-medium">GPA</th>
                      <th className="px-3 py-2 font-medium">Ranking</th>
                      <th className="px-3 py-2 font-medium">Status</th>
                      <th className="px-3 py-2 font-medium">Assigned</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview.rows.map((row) => (
                      <tr key={row.student._id} className="border-t align-top">
                        <td className="px-3 py-2">
                          {row.student.fullName}
                          <span className="block font-mono text-xs text-muted-foreground">
                            <StudentId studentId={row.student.studentId} /> · semester{' '}
                            {row.student.currentSemester}
                          </span>
                        </td>
                        <td className="px-3 py-2 font-mono">{row.student.gpa ?? '—'}</td>
                        <td className="px-3 py-2 font-mono text-xs">
                          <Codes codes={row.choices} separator=" › " />
                        </td>
                        <td className="px-3 py-2">
                          {row.status ? (
                            <StatusBadge
                              label={ELECTIVE_STATUS_LABELS[row.status]}
                              tone={TONES[row.status]}
                            />
                          ) : (
                            <StatusBadge label="Not ranked yet" tone="neutral" />
                          )}
                        </td>
                        <td className="px-3 py-2 font-mono text-xs">
                          <Codes codes={row.assigned} separator=", " />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-3">
                <span className="text-sm text-muted-foreground">
                  {totals.pending
                    ? `${totals.pending} ${totals.pending === 1 ? 'ranking is' : 'rankings are'} waiting`
                    : 'No rankings are waiting'}
                </span>
                <Button onClick={() => setConfirm(true)} disabled={!totals.pending}>
                  Assign electives
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        title="Assign electives now?"
        description="Each waiting student gets up to 2 of their ranked electives, added to their schedule straight away, and is notified. Their ranking can't change afterwards."
        confirmLabel="Assign electives"
        onConfirm={async () => {
          const { message } = await api.post('/electives/assign', { term })
          toast.success(message)
          setReload((value) => value + 1)
        }}
      />
    </>
  )
}

// Course codes that wrap between codes, never inside one ("CSEN 913").
function Codes({ codes, separator }) {
  if (!codes.length) return '—'
  return codes.map((code, index) => (
    <span key={code} className="whitespace-nowrap">
      {code}
      {index < codes.length - 1 && separator}
    </span>
  ))
}
