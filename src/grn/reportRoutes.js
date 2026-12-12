import express from 'express';
import { authenticateToken } from '../middleware/authMiddleware.js';
import {
  getWoGrnReport,
  exportWoGrnReportExcel
} from './reportController.js';

const router = express.Router();

router.use(authenticateToken);

router.get('/', getWoGrnReport);
router.get('/export', exportWoGrnReportExcel);

export default router;
