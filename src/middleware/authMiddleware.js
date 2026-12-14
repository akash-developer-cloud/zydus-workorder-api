import jwt from 'jsonwebtoken';
import prisma from '../config/prisma.js';
import {
  fetchZydusUserModuleSites,
  fetchZydusUserPermissions,
  provisionUserFromZydusApp
} from '../services/zydusAppService.js';
import {
  WO_DEFAULT_RIGHTS
} from '../config/workOrderConfig.js';
import {
  canCancelApprovedDoc,
  hasCentralPermission,
  hasGrnAccess
} from '../workorder/siteAccess.js';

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
      isSuperAdmin: true,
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

    const tokenIsSuperAdmin = Boolean(decoded.isSuperAdmin || decoded.role === 'SUPER_ADMIN');
    const rawPermissions = await fetchZydusUserPermissions({
      ...user,
      isSuperAdmin: Boolean(user.isSuperAdmin || tokenIsSuperAdmin)
    });
    const userPermissions = [
      ...new Set(
        (Array.isArray(rawPermissions) ? rawPermissions : [])
          .map((p) => String(p || '').trim().toUpperCase())
          .filter(Boolean)
      )
    ];
    const isSuperAdmin = Boolean(
      user.isSuperAdmin ||
      tokenIsSuperAdmin ||
      userPermissions.includes('SUPER_ADMIN')
    );

    const effectiveUser = {
      ...user,
      isSuperAdmin,
      rights: user.rights || WO_DEFAULT_RIGHTS,
      permissions: userPermissions
    };

    const userSitesList = await fetchZydusUserModuleSites(effectiveUser, token);
    const defaultSite = userSitesList[0] || null;

    req.user = {
      id: user.id,
      username: user.username,
      email: user.email,
      name: user.name,
      isSuperAdmin,
      empCode: user.empCode || null,
      department: user.department || null,
      departmentId: user.departmentId || null,
      mobileNo: user.mobileNo || null,
      rights: effectiveUser.rights,
      canCancelApproved: canCancelApprovedDoc(effectiveUser),
      canAccessGrn: hasGrnAccess(effectiveUser),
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
  if (req.user && (req.user.isSuperAdmin || hasCentralPermission(req.user, 'ADMIN', 'SUPER_ADMIN'))) {
    next();
  } else {
    res.status(403).json({ success: false, message: 'Admin access required' });
  }
};

export const requireSuperAdmin = (req, res, next) => {
  if (req.user && (req.user.isSuperAdmin || hasCentralPermission(req.user, 'SUPER_ADMIN'))) {
    next();
  } else {
    res.status(403).json({ success: false, message: 'Super Admin access required' });
  }
};
