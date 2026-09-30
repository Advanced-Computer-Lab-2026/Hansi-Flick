import {
  ADVISING_WORKFLOW_STATUS,
  NORMAL_WORKFLOW_STATUS,
  ROLES,
  SCHEDULE_STATUS,
} from '../constants/index.js'
import { StudentSchedule } from '../models/index.js'

// Owner: Abdelrahman (reqs 6, 8, 50). Also used by Nour (profile, req 4) and
// Mohy (student workspace).
//
// Workflow status is derived from stored schedule actions, never written to the
// User document. Sprint 2 request models can be added to this decision tree
// without changing the directory API.

const BLOCKING_STEPS = Object.freeze({
  NORMAL_UNASSIGNED: 'Schedule assignment pending',
  ADVISING_NOT_STARTED: 'Advisor schedule draft',
  ADVISING_DRAFT: 'Complete schedule draft',
  ADVISING_REVIEW: 'Student review',
  ADVISING_PROCESSED: null,
  ADVISING_REOPENED: 'Reopened schedule review',
})

function latestUpdate(student, schedule) {
  return (
    schedule?.updatedAt ??
    schedule?.processedAt ??
    schedule?.readyForReviewAt ??
    schedule?.reopenedAt ??
    student.updatedAt ??
    null
  )
}

function normalStatus(schedule) {
  // Normal students are assigned from a processed standard template in Sprint 1.
  // Keep a valid normal-student status even if a partially seeded record is opened.
  return {
    status: NORMAL_WORKFLOW_STATUS.SCHEDULE_ASSIGNED,
    blockingStep:
      schedule?.status === SCHEDULE_STATUS.PROCESSED ? null : BLOCKING_STEPS.NORMAL_UNASSIGNED,
  }
}

function advisingStatus(schedule) {
  if (!schedule) {
    return {
      status: ADVISING_WORKFLOW_STATUS.NOT_STARTED,
      blockingStep: BLOCKING_STEPS.ADVISING_NOT_STARTED,
    }
  }

  if (schedule.reopenedAt) {
    return {
      status: ADVISING_WORKFLOW_STATUS.REOPENED,
      blockingStep: BLOCKING_STEPS.ADVISING_REOPENED,
    }
  }

  switch (schedule.status) {
    case SCHEDULE_STATUS.READY_FOR_STUDENT_REVIEW:
      return {
        status: ADVISING_WORKFLOW_STATUS.READY_FOR_STUDENT_REVIEW,
        blockingStep: BLOCKING_STEPS.ADVISING_REVIEW,
      }
    case SCHEDULE_STATUS.PROCESSED:
      return {
        status: ADVISING_WORKFLOW_STATUS.PROCESSED,
        blockingStep: BLOCKING_STEPS.ADVISING_PROCESSED,
      }
    case SCHEDULE_STATUS.DRAFT:
    default:
      return {
        status: ADVISING_WORKFLOW_STATUS.DRAFT,
        blockingStep: BLOCKING_STEPS.ADVISING_DRAFT,
      }
  }
}

export function deriveWorkflowStatus(student, schedule) {
  const result =
    student.role === ROLES.NORMAL_STUDENT ? normalStatus(schedule) : advisingStatus(schedule)
  return { ...result, updatedAt: latestUpdate(student, schedule) }
}

export async function getWorkflowStatus(student, schedule) {
  const resolvedSchedule =
    schedule === undefined
      ? await StudentSchedule.findOne({ student: student._id }).sort({ updatedAt: -1 }).lean()
      : schedule
  return deriveWorkflowStatus(student, resolvedSchedule)
}
