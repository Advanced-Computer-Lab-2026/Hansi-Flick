// Owner: Abdelrahman (reqs 6, 8, 50). Also used by Nour (profile, req 4) and
// Mohy (student workspace).
//
// Returns a student's scheduling workflow status and blocking step, derived from
// their StudentSchedule (and, in Sprint 2, related requests). Never stored or set
// by hand (reqs 6, 59). Values come from NORMAL_WORKFLOW_STATUS and
// ADVISING_WORKFLOW_STATUS in constants.
//
// Placeholder: returns nulls until implemented, so callers can already use it.
export async function getWorkflowStatus(_student) {
  return { status: null, blockingStep: null, updatedAt: null }
}
