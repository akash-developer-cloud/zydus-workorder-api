import jwt from 'jsonwebtoken';
import prisma from '../config/prisma.js';
import {
  fetchZydusUserModuleSites,
  fetchZydusUserPermissions,
  provisionUserFromZydusApp
} from '../services/zydusAppService.js';
import {
  WO_DEFAULT_RIGHTS,
  WO_LEGACY_PRIVILEGED_CANCEL_USERNAMES
} from '../config/workOrderConfig.js';

export const authenticateToken = async (req, res, next) => {
  // SECURITY: Explicitly reject token in query parameters to prevent leakage in URLs/logs/history
  if (req.query && (req.query.token || req.query.access_token)) {
    return res.status(401).json({
      success: false,
      message: 'Authentication through query parameters is rejected for security reasons. Please use Authorization header.'
    });
  }

  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ success: false, message: 'Access token required' });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET || 'zydus_gatepass_secret_jwt_key_2026');

    const userSelect = {
      id: true,
      username: true,
      email: true,
      name: true,
      role: true,
      status: true,
      department: true,
      departmentId: true,
      empCode: true,
      mobileNo: true,
      rights: true,
      canCancelApproved: true,
      canAccessGrn: true
    };

    // 1. Direct Gate Pass token lookup by UUID
    let user = null;
    if (decoded.id && typeof decoded.id === 'string' && decoded.id.length >= 32) {
      user = await prisma.user.findUnique({
        where: { id: decoded.id },
        select: userSelect
      });
    }

    // 2. Microservice / central zydus-app token fallback (resolves user by username, loginId, or employee code)
    if (!user) {
      const candidateUsernames = [
        decoded.username,
        decoded.userName,
        decoded.loginId,
        typeof decoded.id === 'string' && decoded.id.length < 32 ? decoded.id : null
      ].filter(Boolean);

      const candidateEmpCodes = [
        decoded.empCode,
        decoded.emp_code,
        decoded.employeeCode,
        decoded.empId
      ].filter(Boolean);

      const orConditions = [
        ...candidateUsernames.map(u => ({ username: { equals: String(u).trim(), mode: 'insensitive' } })),
        ...candidateEmpCodes.map(e => ({ empCode: { equals: String(e).trim(), mode: 'insensitive' } }))
      ];

      if (orConditions.length > 0) {
        user = await prisma.user.findFirst({
          where: { OR: orConditions },
          select: userSelect
        });
      }
    }

    // 3. Auto-provision on-the-fly from ZydusApp if user was assigned module rights in ZydusApp
    if (!user) {
      const identifiers = [
        decoded.username,
        decoded.userName,
        decoded.loginId,
        decoded.empCode,
        decoded.emp_code,
        decoded.employeeCode,
        decoded.empId,
        decoded.id
      ].filter(Boolean);

      const provisioned = await provisionUserFromZydusApp(identifiers);
      if (provisioned) {
        user = await prisma.user.findUnique({
          where: { id: provisioned.id },
          select: userSelect
        });
      }
    }

    if (!user) {
      return res.status(403).json({
        success: false,
        message: 'Access denied: You have not been assigned permissions in Material Gate Pass. Please contact Administrator.'
      });
    }

    if (user.status !== 'active') {
      return res.status(403).json({ success: false, message: 'Invalid or inactive user account' });
    }

    const userSitesList = await fetchZydusUserModuleSites(user, token);
    const userPermissions = await fetchZydusUserPermissions(user);
    const defaultSite = userSitesList[0] || null;

    req.user = {
      id: user.id,
      username: user.username,
      email: user.email,
      name: user.name,
      role: user.role,
      empCode: user.empCode || null,
      department: user.department || null,
      departmentId: user.departmentId || null,
      mobileNo: user.mobileNo || null,
      rights: user.rights || WO_DEFAULT_RIGHTS,
      canCancelApproved: Boolean(
        user.canCancelApproved ||
        user.role === 'SUPER_ADMIN' ||
        WO_LEGACY_PRIVILEGED_CANCEL_USERNAMES.includes(String(user.username || '').trim())
      ),
      canAccessGrn: user.canAccessGrn !== false,
      permissions: userPermissions,
      siteId: defaultSite?.id || null,
      siteCode: defaultSite?.siteCode || null,
      siteName: defaultSite?.siteName || null,
      defaultSite,
      sites: userSitesList
    };
    next();
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      return res.status(401).json({ success: false, message: 'Invalid or expired token', code: 'TOKEN_EXPIRED' });
    }
    return res.status(403).json({ success: false, message: 'Invalid or expired token' });
  }
};

export const requireAdmin = (req, res, next) => {
  if (req.user && (req.user.role === 'ADMIN' || req.user.role === 'SUPER_ADMIN')) {
    next();
  } else {
    res.status(403).json({ success: false, message: 'Admin access required' });
  }
};

export const requireSuperAdmin = (req, res, next) => {
  if (req.user && req.user.role === 'SUPER_ADMIN') {
    next();
  } else {
    res.status(403).json({ success: false, message: 'Super Admin access required' });
  }
};
