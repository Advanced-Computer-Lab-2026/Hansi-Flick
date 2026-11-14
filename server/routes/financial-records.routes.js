import { Router } from 'express'
import { ROLES } from '../constants/index.js'
import authenticate from '../middleware/authenticate.js'
import requireRole from '../middleware/require-role.js'
import {
  getFinancialRecord,
  getFinancialRecords,
} from '../controllers/financial-records.controller.js'

const router = Router()

// Mounted at /api/financial-records. Coordinators and Administrators only.
router.get(
  '/',
  authenticate,
  requireRole(ROLES.COORDINATOR, ROLES.ADMINISTRATOR),
  getFinancialRecords,
)

router.get(
  '/:id',
  authenticate,
  requireRole(ROLES.COORDINATOR, ROLES.ADMINISTRATOR),
  getFinancialRecord,
)

export default router
