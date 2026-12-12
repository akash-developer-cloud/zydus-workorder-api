import express from 'express';
import {
  getUsers,
  getUserById,
  createUser,
  updateUser,
  deleteUser,
  getZydusAppDepartmentsHandler,
  getZydusAppSitesHandler,
  searchZydusAppEmployeeHandler,
  importZydusAppUserHandler,
  getZydusAppUsersHandler,
  syncZydusAppUserRoleHandler,
  syncZydusModuleUsers
} from '../controllers/userController.js';
import { authenticateToken, requireSuperAdmin } from '../middleware/authMiddleware.js';

const router = express.Router();

router.use(authenticateToken);

// Top button one-click sync for Material GRN Gatepass assigned users
router.post('/sync-zydus-users', requireSuperAdmin, syncZydusModuleUsers);

// ZydusApp & HINAI employee search & import endpoints (Super Admin only)
router.get('/zydusapp/users', getZydusAppUsersHandler);
router.post('/zydusapp/sync-role', syncZydusAppUserRoleHandler);
router.get('/zydusapp/sites', getZydusAppSitesHandler);
router.get('/zydusapp/departments', getZydusAppDepartmentsHandler);
router.get('/zydusapp/search-employee', searchZydusAppEmployeeHandler);
router.post('/zydusapp/import', importZydusAppUserHandler);

// Standard user management endpoints
router.get('/', getUsers);
router.get('/:id', getUserById);
router.post('/', createUser);
router.put('/:id', updateUser);
router.delete('/:id', deleteUser);

export default router;
