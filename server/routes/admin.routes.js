import { Router } from 'express';
import authenticate from '../middleware/authenticate.js';
import requireRole from '../middleware/require-role.js';
import { ROLES } from '../constants/index.js';
import { getFinancialRecords } from '../controllers/financial.controller.js';

const router = Router();

// Req 98: Coordinators and Administrators can view financial records.
router.get('/financial-records', 
  authenticate, 
  requireRole(...[ROLES.COORDINATOR, ROLES.ADMINISTRATOR]), 
  getFinancialRecords
);

export default router;
