import express from 'express';
import { authenticateToken } from '../middleware/authMiddleware.js';
import { uploadGrnDocs } from '../middleware/docUploadMiddleware.js';
import {
  listGrns,
  getNextGrnNumber,
  checkDuplicateInvoice,
  getGrnById,
  createGrn,
  updateGrn,
  approveGrn,
  cancelGrn,
  generateGrnPdf
} from './grnController.js';

const router = express.Router();

router.use(authenticateToken);

router.get('/', listGrns);
router.get('/next-number', getNextGrnNumber);
router.get('/check-invoice', checkDuplicateInvoice);
router.get('/:grnId', getGrnById);
router.post('/', uploadGrnDocs, createGrn);
router.put('/:grnId', uploadGrnDocs, updateGrn);
router.patch('/:grnId/approve', approveGrn);
router.patch('/:grnId/cancel', cancelGrn);
router.get('/:grnId/pdf', generateGrnPdf);

export default router;
