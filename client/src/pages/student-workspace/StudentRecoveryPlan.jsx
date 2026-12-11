import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import ConfirmDialog from '@/components/ConfirmDialog'
import EmptyState from '@/components/EmptyState'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { APPOINTMENT_TOPICS, RECOVERY_PLAN_STATUS } from '@/constants'
import api, { getErrorMessage } from '@/lib/api'
import { PlanCard, PlanCourses, PlanHistory, PlanPicker, PlanSummary } from './RecoveryPlanParts'
import { openPlans, planTitle, shownPlan } from './recovery-plan-format'

// Owner: Mohy (MS3 Recovery). The student's Recovery plan tab on the Academic record
// page: review and accept the Advisor's plan, then follow its progress (read-only).
export default function StudentRecoveryPlan({ studentId }) {
  const [plans, setPlans] = useState(null)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const [confirming, setConfirming] = useState(false)
  // Which open plan is shown when there is one per semester.
  const [chosenId, setChosenId] = useState(null)

  useEffect(() => {
    const controller = new AbortController()
    api
      .get(`/students/${studentId}/recovery-plans`, { signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) setPlans(data)
      })
      .catch((err) => {
        if (controller.signal.aborted) return
        const message = getErrorMessage(err, 'Could not load your recovery plan')
        setError(message)
        toast.error(message)
      })
    return () => controller.abort()
  }, [studentId, reload])

  const refresh = () => {
    setError('')
    setReload((value) => value + 1)
  }

  if (error) {
    return (
      <div role="alert">
        <EmptyState
          title="Could not load your recovery plan"
          description={error}
          action={
            <Button variant="outline" onClick={refresh}>
              Try again
            </Button>
          }
        />
      </div>
    )
  }
  if (!plans) return <Skeleton className="h-64 w-full" />

  const plan = shownPlan(plans, chosenId)
  if (!plan) {
    return (
      <EmptyState
        title="No recovery plan"
        description="When you're on probation, your Advisor can prepare a recovery plan for you to review here."
      />
    )
  }

  return (
    <div className="space-y-6">
      <PlanPicker plans={openPlans(plans)} value={plan._id} onChange={setChosenId} />
      <p className="text-sm text-muted-foreground">
        Your official course and grade targets for getting off probation. Your Advisor tracks your
        mid-term grades against them.
      </p>
      <PlanSummary
        plan={plan}
        notice={
          plan.canAccept
            ? 'Your Advisor prepared this plan. Review it, then accept it to start.'
            : plan.status === RECOVERY_PLAN_STATUS.ACTIVE
              ? 'You accepted this plan. Your Advisor enters mid-term grades and the projected GPA updates.'
              : null
        }
        actions={
          <>
            <Button variant="outline" asChild>
              <Link to={`/appointments?book=${APPOINTMENT_TOPICS.PROBATION}`}>
                Book a meeting with your Advisor
              </Link>
            </Button>
            {plan.canAccept && <Button onClick={() => setConfirming(true)}>Accept plan</Button>}
          </>
        }
      />
      <PlanCard
        label="Courses"
        title="Courses"
        description="Target grades are final-grade targets; mid-term grades appear once entered."
      >
        <PlanCourses plan={plan} />
      </PlanCard>
      <PlanHistory plan={plan} />
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={`Accept ${planTitle(plan)}?`}
        description="The plan becomes active and your Advisor is notified. You can't change it afterwards."
        confirmLabel="Accept plan"
        successMessage="Recovery plan accepted"
        onConfirm={async () => {
          await api.post(`/students/recovery-plans/${plan._id}/accept`)
          refresh()
        }}
      />
    </div>
  )
}
