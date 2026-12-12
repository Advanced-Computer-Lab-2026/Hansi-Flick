import { useEffect, useRef, useState } from 'react'
import { GripHorizontal, X } from 'lucide-react'
import { Link } from 'react-router'
import StatusBadge from '@/components/StatusBadge'
import { Button } from '@/components/ui/button'
import { RECOVERY_PLAN_STATUS, RECOVERY_PLAN_STATUS_LABELS } from '@/constants'
import api from '@/lib/api'
import {
  OPEN_STATUSES,
  STATUS_TONES,
  formatGpa,
  gradeLabel,
  planTitle,
} from '@/pages/student-workspace/recovery-plan-format'

// Owner: Layal. The student's open recovery plan for this semester, in a small window
// that floats over the schedule builder and Groups & times (bottom left, clear of
// the Back/Next buttons) and can be dragged
// anywhere, so the Advisor can follow the plan while building the schedule.
//   <RecoveryPlanWindow studentId={id} termId={termId} courseIds={idsInTheDraft} />
// With no plan, suggests creating one when the server allows it (probation, Advisor).
// Otherwise shows nothing when there is no open plan for this semester, or the plan can't be
// read (Coordinators see plans read-only; other roles get a 403 and nothing shows).
export default function RecoveryPlanWindow({ studentId, termId, courseIds }) {
  const [plan, setPlan] = useState(null)
  // No plan for this semester, but one can be created for it (the student is on
  // probation, the viewer is their Advisor and this semester has no open plan).
  const [suggest, setSuggest] = useState(false)
  // Stays open across the builder's steps (they are separate pages) until closed.
  const storageKey = `recovery-window-open:${studentId}`
  const [open, setOpenState] = useState(() => sessionStorage.getItem(storageKey) === '1')
  const setOpen = (next) =>
    setOpenState((value) => {
      const result = typeof next === 'function' ? next(value) : next
      if (result) sessionStorage.setItem(storageKey, '1')
      else sessionStorage.removeItem(storageKey)
      return result
    })

  useEffect(() => {
    if (!termId) return
    const controller = new AbortController()
    api
      .get(`/students/${studentId}/recovery-plans`, { signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return
        const found = data.find(
          (item) =>
            OPEN_STATUSES.includes(item.status) && String(item.term?._id) === String(termId),
        )
        setPlan(found ?? null)
        if (found) return
        return api
          .get(`/students/${studentId}/recovery-plans/options`, { signal: controller.signal })
          .then(({ data: options }) => {
            if (controller.signal.aborted) return
            const choice = options.terms?.find((term) => String(term._id) === String(termId))
            setSuggest(Boolean(options.canCreate && choice && !choice.hasOpenPlan))
          })
      })
      .catch(() => {})
    return () => controller.abort()
  }, [studentId, termId])

  if (!plan) {
    if (!suggest) return null
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card p-3 text-sm">
        <p>This student is on probation and has no recovery plan for this semester.</p>
        <Button variant="outline" size="sm" asChild>
          <Link to={`/students/${studentId}?tab=recovery-plan&planTerm=${termId}`}>
            Create a recovery plan
          </Link>
        </Button>
      </div>
    )
  }
  const inDraft = new Set(courseIds.map(String))
  const missing = plan.courses.filter((item) => !inDraft.has(String(item.course._id))).length

  return (
    <>
      <Button
        variant="outline"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="self-start"
      >
        Recovery plan: {planTitle(plan)}
        {missing > 0 && <StatusBadge tone="warning" label={`${missing} not added`} />}
      </Button>
      {open && (
        <PlanWindow
          plan={plan}
          studentId={studentId}
          inDraft={inDraft}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  )
}

function PlanWindow({ plan, studentId, inDraft, onClose }) {
  const windowRef = useRef(null)
  const drag = useRef(null)
  const offset = useRef({ x: 0, y: 0 })

  // Escape closes the window, like a dialog (it isn't modal, so the page stays usable).
  useEffect(() => {
    const onKey = (event) => event.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  // Dragging moves the window with a transform set on the element itself, so it never
  // re-renders while moving. It can't be dragged fully off the screen.
  const startDrag = (event) => {
    if (event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { x: event.clientX, y: event.clientY, from: { ...offset.current } }
  }
  const moveDrag = (event) => {
    if (!drag.current || !windowRef.current) return
    const box = windowRef.current.getBoundingClientRect()
    // Where the window would sit with no drag at all.
    const homeLeft = box.left - offset.current.x
    const homeTop = box.top - offset.current.y
    // Keep at least 48px of the window on screen.
    const left = Math.min(
      Math.max(homeLeft + drag.current.from.x + event.clientX - drag.current.x, 48 - box.width),
      window.innerWidth - 48,
    )
    const top = Math.min(
      Math.max(homeTop + drag.current.from.y + event.clientY - drag.current.y, 0),
      window.innerHeight - 48,
    )
    const clampedX = left - homeLeft
    const clampedY = top - homeTop
    offset.current = { x: clampedX, y: clampedY }
    windowRef.current.style.transform = `translate(${clampedX}px, ${clampedY}px)`
  }
  const endDrag = () => {
    drag.current = null
  }

  return (
    <section
      ref={windowRef}
      role="dialog"
      aria-label={`Recovery plan: ${planTitle(plan)}`}
      className="fixed bottom-6 left-6 z-50 flex max-h-96 w-64 flex-col overflow-hidden rounded-xl border bg-card shadow-lg"
    >
      <div
        onPointerDown={startDrag}
        onPointerMove={moveDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        className="flex cursor-grab touch-none items-center justify-between gap-2 border-b bg-muted px-3 py-2 select-none active:cursor-grabbing"
      >
        <div className="flex items-center gap-2">
          <GripHorizontal aria-hidden="true" className="size-4 text-muted-foreground" />
          <h2 className="font-display text-sm">Recovery plan: {planTitle(plan)}</h2>
        </div>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Close recovery plan"
          onPointerDown={(event) => event.stopPropagation()}
          onClick={onClose}
        >
          <X aria-hidden="true" />
        </Button>
      </div>

      <div className="flex flex-col gap-3 overflow-y-auto p-3 text-sm">
        {/* Draft: waiting for the student; Active: the student accepted it. */}
        <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <StatusBadge
            label={RECOVERY_PLAN_STATUS_LABELS[plan.status] ?? plan.status}
            tone={STATUS_TONES[plan.status]}
          />
          {plan.status === RECOVERY_PLAN_STATUS.ACTIVE
            ? 'Accepted by the student'
            : 'Waiting for the student to accept'}
        </p>
        <dl className="grid grid-cols-2 gap-2">
          <div>
            <dt className="text-xs text-muted-foreground">Target GPA</dt>
            <dd className="font-mono">{formatGpa(plan.targetGpa)}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Max credit hours</dt>
            <dd className="font-mono">{plan.maxCreditHours ?? '—'}</dd>
          </div>
        </dl>

        <ul className="flex flex-col divide-y">
          {plan.courses.map((item) => {
            const added = inDraft.has(String(item.course._id))
            return (
              <li key={item.course._id} className="flex flex-col gap-1 py-2">
                <div className="flex items-start justify-between gap-2">
                  <span>
                    <span className="font-mono font-medium">{item.course.code}</span>{' '}
                    {item.course.name}
                  </span>
                  <StatusBadge
                    tone={added ? 'success' : 'warning'}
                    label={added ? 'In schedule' : 'Not added yet'}
                  />
                </div>
                <p className="text-xs text-muted-foreground">
                  {item.isRetake ? 'Retake · ' : ''}
                  {item.course.creditHours} hours · target grade {gradeLabel(item.targetGrade)}
                </p>
              </li>
            )
          })}
        </ul>

        <Link
          to={`/students/${studentId}?tab=recovery-plan`}
          className="text-sm font-medium text-primary underline-offset-4 hover:underline"
        >
          View full plan
        </Link>
      </div>
    </section>
  )
}
