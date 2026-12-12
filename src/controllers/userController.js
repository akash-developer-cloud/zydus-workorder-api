import bcrypt from 'bcryptjs';
import prisma from '../config/prisma.js';
import response from '../utils/response.js';
import { getZydusAppDepartments, getZydusAppSites, searchZydusAppEmployee } from '../config/zydusappDb.js';
import {
  fetchZydusUsersFromApi,
  fetchZydusModuleAssignedUsers,
  fetchZydusUserModuleSites,
  fetchZydusUserPermissions
} from '../services/zydusAppService.js';

export const getUsers = async (req, res) => {
  try {
    const { page, limit, search } = req.query;

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const pageSize = Math.max(1, parseInt(limit, 10) || 10);
    const skip = (pageNum - 1) * pageSize;

    const where = {
      role: { not: 'SUPER_ADMIN' }
    };

    if (search && search.trim()) {
      const s = search.trim();
      where.OR = [
        { username: { contains: s, mode: 'insensitive' } },
        { name: { contains: s, mode: 'insensitive' } },
        { email: { contains: s, mode: 'insensitive' } },
        { role: { contains: s, mode: 'insensitive' } },
        { empCode: { contains: s, mode: 'insensitive' } },
        { department: { contains: s, mode: 'insensitive' } }
      ];
    }

    const [users, totalRecords] = await Promise.all([
      prisma.user.findMany({
        where,
        skip,
        take: pageSize,
        select: {
          id: true,
          username: true,
          email: true,
          name: true,
          role: true,
          status: true,
          empCode: true,
          department: true,
          departmentId: true,
          createdAt: true
        },
        orderBy: { createdAt: 'desc' }
      }),
      prisma.user.count({ where })
    ]);

    const usersWithSites = await Promise.all(
      users.map(async (u) => {
        const assignedSites = await fetchZydusUserModuleSites(u).catch(() => []);
        const assignedModules = await fetchZydusUserPermissions(u).catch(() => []);
        return {
          ...u,
          allowedModules: assignedModules,
          permissions: assignedModules,
          userSites: assignedSites.map(s => ({ site: s }))
        };
      })
    );

    const totalPages = Math.ceil(totalRecords / pageSize) || 1;

    return response.success(res, 'Users fetched successfully', usersWithSites, {
      pagination: {
        totalRecords,
        totalPages,
        currentPage: pageNum,
        pageSize
      }
    });
  } catch (error) {
    return response.serverError(res, 'Failed to fetch users', error);
  }
};

export const getUserById = async (req, res) => {
  try {
    const { id } = req.params;
    const user = await prisma.user.findUnique({
      where: { id },
      select: {
        id: true,
        username: true,
        email: true,
        name: true,
        role: true,
        status: true,
        empCode: true,
        department: true,
        departmentId: true,
        createdAt: true
      }
    });

    if (!user || user.role === 'SUPER_ADMIN') {
      return response.notFound(res, 'User not found');
    }

    const assignedSites = await fetchZydusUserModuleSites(user).catch(() => []);
    const assignedModules = await fetchZydusUserPermissions(user).catch(() => []);
    user.allowedModules = assignedModules;
    user.permissions = assignedModules;
    user.userSites = assignedSites.map(s => ({ site: s }));

    return response.success(res, 'User fetched successfully', user);
  } catch (error) {
    return response.serverError(res, 'Failed to fetch user', error);
  }
};

export const createUser = async (req, res) => {
  try {
    const { username, email, password, name, role, siteIds, empCode, department, departmentId } = req.body;

    if (!username || !password || !name) {
      return response.badRequest(res, 'Username, password, and name are required');
    }

    const sanitizedUsername = username.trim();
    const existingUser = await prisma.user.findUnique({ where: { username: sanitizedUsername } });
    if (existingUser) {
      return response.badRequest(res, 'Username already exists');
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const newUser = await prisma.user.create({
      data: {
        username: sanitizedUsername,
        email: email ? email.trim() : null,
        password: hashedPassword,
        name: name.trim(),
        role: role || 'USER',
        empCode: empCode ? empCode.trim() : null,
        department: department ? department.trim() : null,
        departmentId: departmentId ? String(departmentId).trim() : null
      },
      select: {
        id: true,
        username: true,
        email: true,
        name: true,
        role: true,
        status: true,
        empCode: true,
        department: true,
        departmentId: true,
        createdAt: true
      }
    });

    return response.created(res, 'User created successfully', newUser);
  } catch (error) {
    return response.serverError(res, 'Failed to create user', error);
  }
};

export const updateUser = async (req, res) => {
  try {
    const { id } = req.params;
    const { email, password, name, role, status, siteIds, empCode, department, departmentId } = req.body;

    const targetUser = await prisma.user.findUnique({ where: { id } });
    if (!targetUser || targetUser.role === 'SUPER_ADMIN') {
      return response.forbidden(res, 'Super Admin accounts cannot be modified');
    }

    const updateData = {};
    if (email !== undefined) updateData.email = email ? email.trim() : null;
    if (name !== undefined) updateData.name = name.trim();
    if (role !== undefined) updateData.role = role;
    if (status !== undefined) updateData.status = status;
    if (empCode !== undefined) updateData.empCode = empCode ? empCode.trim() : null;
    if (department !== undefined) updateData.department = department ? department.trim() : null;
    if (departmentId !== undefined) updateData.departmentId = departmentId ? String(departmentId).trim() : null;

    if (password) {
      updateData.password = await bcrypt.hash(password, 10);
    }

    const updatedUser = await prisma.user.update({
      where: { id },
      data: updateData,
      select: {
        id: true,
        username: true,
        email: true,
        name: true,
        role: true,
        status: true,
        empCode: true,
        department: true,
        departmentId: true,
        updatedAt: true
      }
    });

    return response.success(res, 'User updated successfully', updatedUser);
  } catch (error) {
    return response.serverError(res, 'Failed to update user', error);
  }
};

export const deleteUser = async (req, res) => {
  try {
    const { id } = req.params;

    const targetUser = await prisma.user.findUnique({ where: { id } });
    if (!targetUser || targetUser.role === 'SUPER_ADMIN') {
      return response.forbidden(res, 'Super Admin accounts cannot be deleted');
    }

    await prisma.user.delete({ where: { id } });
    return response.success(res, 'User deleted successfully');
  } catch (error) {
    return response.serverError(res, 'Failed to delete user', error);
  }
};

/**
 * Fetch list of active sites from ZydusApp database
 */
export const getZydusAppSitesHandler = async (req, res) => {
  try {
    const sites = await getZydusAppSites();
    return response.success(res, 'ZydusApp sites fetched successfully', sites);
  } catch (error) {
    return response.serverError(res, 'Failed to fetch ZydusApp sites', error);
  }
};

/**
 * Fetch list of departments from ZydusApp database
 */
export const getZydusAppDepartmentsHandler = async (req, res) => {
  try {
    const { search, siteId } = req.query;
    const departments = await getZydusAppDepartments(search, siteId);
    return response.success(res, 'ZydusApp departments fetched successfully', departments);
  } catch (error) {
    return response.serverError(res, 'Failed to fetch ZydusApp departments', error);
  }
};

/**
 * Search employee in ZydusApp by employee code and optional department
 */
export const searchZydusAppEmployeeHandler = async (req, res) => {
  try {
    const { empCode, departmentId, siteId } = req.query;

    if (!empCode || !empCode.trim()) {
      return response.badRequest(res, 'Employee code is required');
    }

    const employees = await searchZydusAppEmployee({ empCode, departmentId, siteId });

    if (!employees || employees.length === 0) {
      return response.notFound(res, 'No employee found matching employee code and department in ZydusApp');
    }

    // Check which employees are already imported in gate pass database
    const empCodes = employees.map(e => e.empCode).filter(Boolean);
    const usernames = employees.map(e => e.username).filter(Boolean);

    const existingUsers = await prisma.user.findMany({
      where: {
        OR: [
          { empCode: { in: empCodes } },
          { username: { in: usernames } }
        ]
      },
      select: { id: true, username: true, empCode: true, name: true, role: true, status: true }
    });

    const existingMap = new Map();
    existingUsers.forEach(u => {
      if (u.empCode) existingMap.set(u.empCode.toLowerCase(), u);
      if (u.username) existingMap.set(u.username.toLowerCase(), u);
    });

    const enrichedEmployees = employees.map(emp => {
      const existing = (emp.empCode && existingMap.get(emp.empCode.toLowerCase())) ||
                       (emp.username && existingMap.get(emp.username.toLowerCase())) || null;

      return {
        ...emp,
        isAlreadyImported: Boolean(existing),
        existingUser: existing
      };
    });

    return response.success(res, 'Employee details retrieved successfully', enrichedEmployees);
  } catch (error) {
    console.log("error" , error);
    return response.serverError(res, 'Failed to search employee in ZydusApp', error);
  }
};

/**
 * Import employee from ZydusApp into Gate Pass User Management
 */
export const importZydusAppUserHandler = async (req, res) => {
  try {
    const { empCode, username, name, email, role, siteIds, department, departmentId } = req.body;

    if (!username || !name) {
      return response.badRequest(res, 'Username and employee name are required');
    }

    const sanitizedUsername = username.trim();
    const sanitizedEmpCode = empCode ? empCode.trim() : null;

    // Check if user already exists
    const existingUser = await prisma.user.findFirst({
      where: {
        OR: [
          { username: { equals: sanitizedUsername, mode: 'insensitive' } },
          ...(sanitizedEmpCode ? [{ empCode: { equals: sanitizedEmpCode, mode: 'insensitive' } }] : [])
        ]
      }
    });

    if (existingUser) {
      return response.badRequest(res, `User with username "${sanitizedUsername}" or employee code "${sanitizedEmpCode}" already exists in system`);
    }

    // Set secure random hash - user will authenticate directly via HINAI API
    const placeholderPassword = await bcrypt.hash(`HINAI_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`, 10);

    const newUser = await prisma.user.create({
      data: {
        username: sanitizedUsername,
        name: name.trim(),
        email: email && email.trim() ? email.trim() : null,
        password: placeholderPassword,
        role: role || 'USER',
        status: 'active',
        empCode: sanitizedEmpCode,
        department: department ? department.trim() : null,
        departmentId: departmentId ? String(departmentId).trim() : null
      },
      select: {
        id: true,
        username: true,
        email: true,
        name: true,
        role: true,
        status: true,
        empCode: true,
        department: true,
        departmentId: true,
        createdAt: true
      }
    });

    return response.created(res, 'User imported successfully from ZydusApp with HINAI authentication', newUser);
  } catch (error) {
    return response.serverError(res, 'Failed to import user from ZydusApp', error);
  }
};

/**
 * Fetch users from ZydusApp API for user syncing table
 */
export const getZydusAppUsersHandler = async (req, res) => {
  try {
    const { search, page, limit } = req.query;
    const authHeader = req.headers['authorization'];

    const result = await fetchZydusUsersFromApi({
      search,
      page: parseInt(page, 10) || 1,
      limit: parseInt(limit, 10) || 20,
      token: authHeader
    });

    const userList = result.users || [];
    const empCodes = userList.map(u => u.emp_id || u.empCode).filter(Boolean);
    const usernames = userList.map(u => u.username).filter(Boolean);

    // Cross reference existing users in Gate Pass local DB
    const existingGatePassUsers = await prisma.user.findMany({
      where: {
        OR: [
          { empCode: { in: empCodes } },
          { username: { in: usernames } }
        ]
      },
      select: { id: true, username: true, empCode: true, role: true, status: true }
    });

    const existingMap = new Map();
    existingGatePassUsers.forEach(u => {
      if (u.empCode) existingMap.set(String(u.empCode).toLowerCase(), u);
      if (u.username) existingMap.set(String(u.username).toLowerCase(), u);
    });

    const enrichedUsers = userList.map(u => {
      const empId = u.emp_id || u.empCode || '';
      const uname = u.username || '';
      const existing = (empId && existingMap.get(String(empId).toLowerCase())) ||
                       (uname && existingMap.get(String(uname).toLowerCase())) || null;

      return {
        id: u.id,
        empCode: empId,
        username: uname,
        name: u.full_name || u.name || uname,
        email: u.email || '',
        mobileNumber: u.mobile_number || u.phone_number || '',
        department: u.dept?.his_dept_name || u.emp_dept || '',
        departmentId: u.dept?.his_dept_id ? String(u.dept.his_dept_id) : (u.emp_dept ? String(u.emp_dept) : null),
        existingRole: existing ? existing.role : null,
        gatePassUserId: existing ? existing.id : null,
        status: existing ? existing.status : 'inactive'
      };
    });

    return response.success(res, 'ZydusApp users fetched successfully', enrichedUsers, {
      pagination: {
        totalRecords: result.total,
        totalPages: Math.ceil(result.total / (parseInt(limit, 10) || 20)) || 1,
        currentPage: parseInt(page, 10) || 1,
        pageSize: parseInt(limit, 10) || 20
      }
    });
  } catch (error) {
    console.error('[getZydusAppUsersHandler] Error:', error);
    return response.serverError(res, 'Failed to fetch ZydusApp users', error);
  }
};

/**
 * Assign role to a ZydusApp user and sync into Gate Pass DB
 */
export const syncZydusAppUserRoleHandler = async (req, res) => {
  try {
    const { empCode, username, name, email, department, departmentId, deptId, his_dept_id, mobileNumber, role } = req.body;
    const resolvedDeptId = departmentId || deptId || his_dept_id || null;

    if (!username && !empCode) {
      return response.badRequest(res, 'Username or Employee Code is required');
    }

    const assignedRole = role || 'USER';
    const sanitizedUsername = String(username || empCode).trim();
    const sanitizedEmpCode = empCode ? String(empCode).trim() : null;

    // Check if user already exists in Gate Pass DB
    let existingUser = await prisma.user.findFirst({
      where: {
        OR: [
          { username: { equals: sanitizedUsername, mode: 'insensitive' } },
          ...(sanitizedEmpCode ? [{ empCode: { equals: sanitizedEmpCode, mode: 'insensitive' } }] : [])
        ]
      }
    });

    if (existingUser) {
      // Update role & info
      const updatedUser = await prisma.user.update({
        where: { id: existingUser.id },
        data: {
          role: assignedRole,
          name: name ? name.trim() : existingUser.name,
          email: email ? email.trim() : existingUser.email,
          department: department ? department.trim() : existingUser.department,
          departmentId: resolvedDeptId ? String(resolvedDeptId).trim() : existingUser.departmentId,
          mobileNumber: mobileNumber ? String(mobileNumber).trim() : existingUser.mobileNumber,
          status: 'active'
        },
        select: {
          id: true,
          username: true,
          empCode: true,
          name: true,
          role: true,
          status: true,
          department: true,
          departmentId: true
        }
      });
      return response.success(res, 'User role updated successfully', updatedUser);
    }

    // Create user in Gate Pass with assigned role
    const placeholderPassword = await bcrypt.hash(`HINAI_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`, 10);
    const newUser = await prisma.user.create({
      data: {
        username: sanitizedUsername,
        empCode: sanitizedEmpCode,
        name: (name || sanitizedUsername).trim(),
        email: email ? email.trim() : null,
        password: placeholderPassword,
        role: assignedRole,
        department: department ? department.trim() : null,
        departmentId: resolvedDeptId ? String(resolvedDeptId).trim() : null,
        status: 'active'
      },
      select: {
        id: true,
        username: true,
        empCode: true,
        name: true,
        role: true,
        status: true,
        department: true,
        departmentId: true
      }
    });

    return response.created(res, 'User synced and role assigned successfully', newUser);
  } catch (error) {
    console.error('[syncZydusAppUserRoleHandler] Error:', error);
    return response.serverError(res, 'Failed to assign role to ZydusApp user', error);
  }
};

/**
 * Automatically sync all users who have MATERIAL_GRN_GATEPASS assigned in ZydusApp
 */
export const syncZydusModuleUsers = async (req, res) => {
  try {
    const moduleUsers = await fetchZydusModuleAssignedUsers();
    if (!moduleUsers || moduleUsers.length === 0) {
      return response.success(res, 'No users found with Material GRN Gatepass permissions in ZydusApp', { count: 0 });
    }

    let syncedCount = 0;
    for (const zUser of moduleUsers) {
      const username = String(zUser.username || zUser.emp_id || '').trim();
      const empCode = String(zUser.emp_id || zUser.username || '').trim();
      if (!username) continue;

      let localUser = await prisma.user.findFirst({
        where: {
          OR: [
            { username: { equals: username, mode: 'insensitive' } },
            ...(empCode ? [{ empCode: { equals: empCode, mode: 'insensitive' } }] : [])
          ]
        }
      });

      if (!localUser) {
        const placeholderPassword = await bcrypt.hash(`HINAI_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`, 10);
        localUser = await prisma.user.create({
          data: {
            username,
            empCode: empCode || null,
            name: zUser.full_name || username,
            email: zUser.email && zUser.email.trim() ? zUser.email.trim() : null,
            department: zUser.emp_dept || null,
            password: placeholderPassword,
            role: 'USER',
            status: 'active'
          }
        });
      } else {
        localUser = await prisma.user.update({
          where: { id: localUser.id },
          data: {
            name: zUser.full_name || localUser.name,
            email: zUser.email && zUser.email.trim() ? zUser.email.trim() : localUser.email,
            status: 'active'
          }
        });
      }

      // Sync user sites specifically assigned for MATERIAL_GRN_GATEPASS
      await fetchZydusUserModuleSites(localUser);
      syncedCount++;
    }

    return response.success(res, `Successfully synced ${syncedCount} users assigned to Material GRN Gatepass from ZydusApp`, { count: syncedCount });
  } catch (error) {
    console.error('[syncZydusModuleUsers] Error:', error);
    return response.serverError(res, 'Failed to sync users from ZydusApp', error);
  }
};


