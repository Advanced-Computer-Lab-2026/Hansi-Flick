import { Router } from 'express'
import { ROLES } from '../constants/index.js'
import authenticate from '../middleware/authenticate.js'
import requireRole from '../middleware/require-role.js'
import {
  downloadTranscript,
  listTranscriptYears,
  readTranscript,
} from '../controllers/transcripts.controller.js'

// Owner: Mohy. Requirement 55 transcript endpoints, mounted at /api/students.
const router = Router()

// Both discovery and transcript reads enforce the same roles and ownership.
const TRANSCRIPT_ROLES = [ROLES.ADVISING_STUDENT, ROLES.ADVISOR, ROLES.COORDINATOR]
router.get(
  '/:id/transcript-years',
  authenticate,
  requireRole(...TRANSCRIPT_ROLES),
  listTranscriptYears,
)
router.get('/:id/transcripts', authenticate, requireRole(...TRANSCRIPT_ROLES), readTranscript)
router.get(
  '/:id/transcripts/pdf',
  authenticate,
  requireRole(...TRANSCRIPT_ROLES),
  downloadTranscript,
)

export default router
