import express from 'express';
import {
  getUserSites,
  getAllSites,
  createSite,
  updateSite,
  deleteSite
} from '../controllers/siteController.js';
import { authenticateToken, requireSuperAdmin } from '../middleware/authMiddleware.js';

const router = express.Router();

router.use(authenticateToken);

router.get('/user-sites', getUserSites);
router.get('/', getAllSites);
router.post('/', requireSuperAdmin, createSite);
router.put('/:id', requireSuperAdmin, updateSite);
router.delete('/:id', requireSuperAdmin, deleteSite);

export default router;
