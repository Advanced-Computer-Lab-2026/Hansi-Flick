import { randomBytes } from 'node:crypto'
import { PAYMENT_STATUS } from '../constants/index.js'

// Owner: Adham (req 91). A sandbox payment gateway, like a payment provider's test
// mode: the amount is "charged" and the gateway answers with a result and its own
// transaction reference. The platform never receives, stores or logs card numbers,
// CVVs or gateway passwords (req 91); the student only picks which test outcome
// the sandbox should return, the way test cards behave in a real provider's sandbox.
export const GATEWAY_TEST_OUTCOMES = Object.freeze({
  APPROVE: 'approve',
  DECLINE: 'decline',
  CANCEL: 'cancel',
})

export const GATEWAY_TEST_OUTCOME_LABELS = Object.freeze({
  [GATEWAY_TEST_OUTCOMES.APPROVE]: 'Approve the payment',
  [GATEWAY_TEST_OUTCOMES.DECLINE]: 'Decline the payment',
  [GATEWAY_TEST_OUTCOMES.CANCEL]: 'Cancel at the gateway',
})

export const isGatewayTestOutcome = (value) => Object.values(GATEWAY_TEST_OUTCOMES).includes(value)

// Returns { status, transactionReference?, failureReason? } for one charge. Only an
// approved charge has a transaction reference (a Payment can only be paid with one).
export function chargeSandboxGateway({ outcome = GATEWAY_TEST_OUTCOMES.APPROVE } = {}) {
  if (outcome === GATEWAY_TEST_OUTCOMES.DECLINE) {
    return { status: PAYMENT_STATUS.FAILED, failureReason: 'Card declined (sandbox)' }
  }
  if (outcome === GATEWAY_TEST_OUTCOMES.CANCEL) {
    return {
      status: PAYMENT_STATUS.CANCELLED,
      failureReason: 'Payment cancelled at the gateway (sandbox)',
    }
  }
  return {
    status: PAYMENT_STATUS.PAID,
    transactionReference: `sandbox_txn_${randomBytes(4).toString('hex').toUpperCase()}`,
  }
}
