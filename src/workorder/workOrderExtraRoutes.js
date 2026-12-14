import express from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { authenticateToken } from '../middleware/authMiddleware.js';
import { listWorkOrderDocs, deleteWorkOrderDoc } from './workOrderController.js';
import {
  getTermCodes,
  getHinaiPosByDate,
  getHinaiPoDetail,
  generateHinaiPoPdf
} from './masterController.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const UPLOADS_ROOT = path.resolve(__dirname, '../../uploads');

const router = express.Router();

router.get('/work-order-docs', authenticateToken, listWorkOrderDocs);
router.delete('/work-order-docs/:attachmentId', authenticateToken, deleteWorkOrderDoc);

router.get('/terms/codes', authenticateToken, getTermCodes);
router.get('/hinai/pos', authenticateToken, getHinaiPosByDate);
router.get('/hinai/pos/pdf', authenticateToken, generateHinaiPoPdf);
router.get('/hinai/pos/detail', authenticateToken, getHinaiPoDetail);
router.get('/hinai/pos/:docNumber/pdf', authenticateToken, generateHinaiPoPdf);
router.get('/hinai/pos/:docNumber', authenticateToken, getHinaiPoDetail);

router.get('/files/:folder/:filename', authenticateToken, (req, res) => {
  const folder = req.params.folder;
  if (!['workorders', 'grns'].includes(folder)) {
    return res.status(404).json({ success: false, message: 'File folder not found' });
  }
  const safeName = path.basename(req.params.filename || '');
  const folderDir = path.resolve(UPLOADS_ROOT, folder);
  const fullPath = path.resolve(folderDir, safeName);
  if (!fullPath.startsWith(folderDir + path.sep) || !fs.existsSync(fullPath)) {
    return res.status(404).json({ success: false, message: 'File not found' });
  }
  return res.sendFile(fullPath);
});

export default router;
