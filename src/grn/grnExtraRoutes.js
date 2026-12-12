import express from 'express';
import { authenticateToken } from '../middleware/authMiddleware.js';
import { listGrnDocs, deleteGrnDoc } from './grnController.js';

const router = express.Router();

router.get('/grn-docs', authenticateToken, listGrnDocs);
router.delete('/grn-docs/:attachmentId', authenticateToken, deleteGrnDoc);

export default router;
