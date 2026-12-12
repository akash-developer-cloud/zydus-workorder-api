import express from 'express';
import { authenticateToken } from '../middleware/authMiddleware.js';
import {
  getMasterSites,
  getMasterStores,
  getMasterVendors,
  getMasterVendorByCode,
  getDefaultClauses
} from './masterController.js';

const router = express.Router();

router.use(authenticateToken);

router.get('/sites', getMasterSites);
router.get('/stores', getMasterStores);
router.get('/vendors', getMasterVendors);
router.get('/vendors/:vendorCode', getMasterVendorByCode);
router.get('/default-clauses', getDefaultClauses);

export default router;
