import express from 'express';
import {
  getAllRoles,
  getRoleById,
  createRole,
  updateRole,
  deleteRole
} from '../controllers/roleController.js';
import { authenticateToken, requireSuperAdmin } from '../middleware/authMiddleware.js';

const router = express.Router();

router.use(authenticateToken);

// All authenticated users can view roles (e.g. for dynamic dropdowns)
router.get('/', getAllRoles);
router.get('/:id', getRoleById);

// Role Master management (Super Admin / Admin)
router.post('/', requireSuperAdmin, createRole);
router.put('/:id', requireSuperAdmin, updateRole);
router.delete('/:id', requireSuperAdmin, deleteRole);

export default router;
