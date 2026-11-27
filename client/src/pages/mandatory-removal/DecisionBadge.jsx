import StatusBadge from '@/components/StatusBadge'
import { REQUEST_DECISION, REQUEST_DECISION_LABELS } from '@/constants'

// Owner: Mohy (reqs 65, 68). One color per removal-request status.
const DECISION_TONES = {
  [REQUEST_DECISION.PENDING]: 'warning',
  [REQUEST_DECISION.APPROVED]: 'success',
  [REQUEST_DECISION.REJECTED]: 'danger',
}

export default function DecisionBadge({ status }) {
  return (
    <StatusBadge label={REQUEST_DECISION_LABELS[status] ?? status} tone={DECISION_TONES[status]} />
  )
}
