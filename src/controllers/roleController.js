import prisma from '../config/prisma.js';
import response from '../utils/response.js';

/**
 * Fetch all roles (for dynamic dropdowns and role master listing)
 */
export const getAllRoles = async (req, res) => {
  try {
    const roles = await prisma.role.findMany({
      where: { deletedAt: null },
      orderBy: { createdAt: 'asc' }
    });
    return response.success(res, 'Roles fetched successfully', roles);
  } catch (error) {
    return response.serverError(res, 'Failed to fetch roles', error);
  }
};

/**
 * Fetch single role by ID
 */
export const getRoleById = async (req, res) => {
  try {
    const { id } = req.params;
    const role = await prisma.role.findFirst({
      where: { id, deletedAt: null }
    });
    if (!role) {
      return response.notFound(res, 'Role not found');
    }
    return response.success(res, 'Role fetched successfully', role);
  } catch (error) {
    return response.serverError(res, 'Failed to fetch role', error);
  }
};

/**
 * Create a new role
 */
export const createRole = async (req, res) => {
  try {
    const { roleCode, roleName, description, status } = req.body;
    if (!roleCode || !roleName) {
      return response.badRequest(res, 'Role Code and Role Name are required');
    }

    const cleanCode = roleCode.trim().toUpperCase().replace(/\s+/g, '_');

    // Check if role code already exists
    const existing = await prisma.role.findFirst({
      where: { roleCode: cleanCode, deletedAt: null }
    });
    if (existing) {
      return response.conflict(res, `Role with code "${cleanCode}" already exists`);
    }

    const newRole = await prisma.role.create({
      data: {
        roleCode: cleanCode,
        roleName: roleName.trim(),
        description: description ? description.trim() : null,
        status: status || 'active'
      }
    });

    return response.created(res, 'Role created successfully', newRole);
  } catch (error) {
    return response.serverError(res, 'Failed to create role', error);
  }
};

/**
 * Update an existing role
 */
export const updateRole = async (req, res) => {
  try {
    const { id } = req.params;
    const { roleCode, roleName, description, status } = req.body;

    const existing = await prisma.role.findUnique({ where: { id } });
    if (!existing) {
      return response.notFound(res, 'Role not found');
    }

    const cleanCode = roleCode ? roleCode.trim().toUpperCase().replace(/\s+/g, '_') : existing.roleCode;

    // Check for conflict if roleCode changed
    if (roleCode && cleanCode !== existing.roleCode) {
      const conflict = await prisma.role.findFirst({
        where: { roleCode: cleanCode, id: { not: id }, deletedAt: null }
      });
      if (conflict) {
        return response.conflict(res, `Role code "${cleanCode}" is already in use`);
      }
    }

    const updatedRole = await prisma.role.update({
      where: { id },
      data: {
        ...(roleCode && { roleCode: cleanCode }),
        ...(roleName && { roleName: roleName.trim() }),
        ...(description !== undefined && { description: description ? description.trim() : null }),
        ...(status && { status })
      }
    });

    return response.success(res, 'Role updated successfully', updatedRole);
  } catch (error) {
    return response.serverError(res, 'Failed to update role', error);
  }
};

/**
 * Delete / deactivate a role
 */
export const deleteRole = async (req, res) => {
  try {
    const { id } = req.params;

    const existing = await prisma.role.findUnique({ where: { id } });
    if (!existing) {
      return response.notFound(res, 'Role not found');
    }

    // Protect core system roles from deletion
    if (['SUPER_ADMIN', 'ADMIN', 'USER'].includes(existing.roleCode)) {
      return response.forbidden(res, `System role "${existing.roleCode}" cannot be deleted`);
    }

    // Check if active users are assigned this role
    const usersWithRole = await prisma.user.count({
      where: { role: existing.roleCode, deletedAt: null }
    });
    if (usersWithRole > 0) {
      return response.badRequest(
        res,
        `Cannot delete role "${existing.roleName}" because ${usersWithRole} active user(s) are currently assigned to it`
      );
    }

    await prisma.role.delete({ where: { id } });
    return response.success(res, 'Role deleted successfully');
  } catch (error) {
    return response.serverError(res, 'Failed to delete role', error);
  }
};
