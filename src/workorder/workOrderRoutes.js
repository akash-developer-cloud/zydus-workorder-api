import express from 'express';
import { authenticateToken } from '../middleware/authMiddleware.js';
import { uploadWorkOrderDocs } from '../middleware/docUploadMiddleware.js';
import {
  listWorkOrders,
  getNextWorkOrderNumber,
  getWorkOrderById,
  createWorkOrder,
  updateWorkOrder,
  updateWorkOrderVendorContact,
  approveWorkOrder,
  cancelWorkOrder,
  exportWorkOrderCsv,
  generateWorkOrderPdf
} from './workOrderController.js';

const router = express.Router();

router.use(authenticateToken);

router.get('/', listWorkOrders);
router.get('/next-number', getNextWorkOrderNumber);
router.get('/:id', getWorkOrderById);
router.post('/', uploadWorkOrderDocs, createWorkOrder);
router.put('/:id', uploadWorkOrderDocs, updateWorkOrder);
router.patch('/:id/vendor-contact', updateWorkOrderVendorContact);
router.patch('/:id/approve', approveWorkOrder);
router.patch('/:id/cancel', cancelWorkOrder);
router.get('/:id/export-csv', exportWorkOrderCsv);
router.get('/:id/pdf', generateWorkOrderPdf);

export default router;
