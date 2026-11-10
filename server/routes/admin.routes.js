import { Router } from 'express';
import authenticate from '../middleware/authenticate.js';
import requireRole from '../middleware/require-role.js';
import { ROLES } from '../constants/index.js';
import {
  getFinancialRecord,
  getFinancialRecords,
} from '../controllers/financial.controller.js'

const router = Router();

// Req 98: Coordinators and Administrators can view financial records.
router.get('/financial-records', 
  authenticate, 
  requireRole(...[ROLES.COORDINATOR, ROLES.ADMINISTRATOR]), 
  getFinancialRecords
);

router.get(
  '/financial-records/:id',
  authenticate,
  requireRole(...[ROLES.COORDINATOR, ROLES.ADMINISTRATOR]),
  getFinancialRecord,
)

export default router;
