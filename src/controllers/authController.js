import https from 'https';
import axios from 'axios';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import prisma from '../config/prisma.js';
import response from '../utils/response.js';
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
  hasGrnAccess
} from '../workorder/siteAccess.js';

// HTTPS Agent for HINAI SSL certificates
const httpsAgent = new https.Agent({
  rejectUnauthorized: false
});

/**
 * Helper to build user session payload and issue JWT token
 */
const issueUserSession = async (res, user) => {
  // Fetch module permissions assigned to user in ZydusApp
  const rawPermissions = await fetchZydusUserPermissions(user);
  const userPermissions = [
    ...new Set(
      (Array.isArray(rawPermissions) ? rawPermissions : [])
        .map((p) => String(p || '').trim().toUpperCase())
        .filter(Boolean)
    )
  ];
  const isSuperAdmin = Boolean(user.isSuperAdmin || userPermissions.includes('SUPER_ADMIN'));
  const effectiveUser = {
    ...user,
    isSuperAdmin,
    rights: user.rights || WO_DEFAULT_RIGHTS,
    permissions: userPermissions
  };

  // Fetch assigned site rights for user specifically for this module
  let userSitesList = await fetchZydusUserModuleSites(effectiveUser);
  if (!userSitesList) userSitesList = [];

  // Prioritize 'AHM' site as default site for multi-site users
  userSitesList.sort((a, b) => {
    if (a.siteCode === 'AHM') return -1;
    if (b.siteCode === 'AHM') return 1;
    return 0;
  });

  const defaultSite = userSitesList.length > 0 ? {
    id: userSitesList[0].id,
    siteCode: userSitesList[0].siteCode,
    siteName: userSitesList[0].siteName
  } : null;

  const token = jwt.sign(
    {
      id: user.id,
      username: user.username,
      isSuperAdmin,
      siteId: defaultSite?.id,
      siteCode: defaultSite?.siteCode
    },
    process.env.JWT_SECRET || 'zydus_gatepass_secret_jwt_key_2026',
    { expiresIn: '24h' }
  );

  const userProfile = {
    id: user.id,
    username: user.username,
    email: user.email,
    name: user.name,
    isSuperAdmin,
    empCode: user.empCode || null,
    department: user.department || null,
    mobileNo: user.mobileNo || null,
    rights: effectiveUser.rights,
    canCancelApproved: canCancelApprovedDoc(effectiveUser),
    canAccessGrn: hasGrnAccess(effectiveUser),
    permissions: userPermissions,
    defaultSite,
    sites: userSitesList
  };

  return response.success(res, 'Login successful', {
    token,
    user: userProfile
  });
};

export const login = async (req, res) => {
  try {
    const { username, password } = req.body;

    if (!username || !password) {
      return response.badRequest(res, 'Username and password are required');
    }

    const sanitizedUsername = username.trim();

    // 1. ROUTE 1: SUPER ADMIN LOGIN (Bypasses HINAI, authenticates via local password)
    const superAdminUser = await prisma.user.findFirst({
      where: {
        username: { equals: sanitizedUsername, mode: 'insensitive' },
        isSuperAdmin: true
      }
    });

    if (superAdminUser) {
      const isMatch = await bcrypt.compare(password, superAdminUser.password);
      if (!isMatch) {
        return response.unauthorized(res, 'Invalid credentials');
      }

      if (superAdminUser.status !== 'active') {
        return response.forbidden(res, 'Account is deactivated');
      }

      return await issueUserSession(res, superAdminUser);
    }

    // 2. ROUTE 2: ALL OTHER USERS (Authenticate with HINAI API as used in zydus-api)
    const himsCredentialUrl = process.env.HIMS_CREATE_CREDENTIAL_URL || 'https://hims.zhhrpl.in/live/portal/createUserCredential';
    const params = new URLSearchParams();
    params.append('userName', sanitizedUsername);
    params.append('password', password);

    let himsData = null;
    try {
      const himsResponse = await axios.post(
        himsCredentialUrl,
        params,
        {
          httpsAgent,
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded'
          },
          timeout: 10000
        }
      );
      himsData = himsResponse.data;
    } catch (himsError) {
      console.error('[HINAI Login Error]:', himsError.response?.data || himsError.message);
      return response.unauthorized(res, 'Invalid credentials');
    }

    if (!himsData || himsData.status !== 'success') {
      return response.unauthorized(res, 'Invalid credentials');
    }

    // 3. HINAI Authenticated: Resolve username / employee ID from HIMS response
    const resolvedLoginId = himsData?.loginId || himsData?.userName || sanitizedUsername;
    const resolvedEmpCode = himsData?.empCode || himsData?.empId || himsData?.employeeId || null;

    // 4. Verify user exists or auto-provision if rights assigned in ZydusApp
    let user = await prisma.user.findFirst({
      where: {
        OR: [
          { username: { equals: String(resolvedLoginId).trim(), mode: 'insensitive' } },
          { username: { equals: sanitizedUsername, mode: 'insensitive' } },
          ...(resolvedEmpCode ? [{ empCode: { equals: String(resolvedEmpCode).trim(), mode: 'insensitive' } }] : []),
          { empCode: { equals: sanitizedUsername, mode: 'insensitive' } }
        ]
      }
    });

    if (!user) {
      // Auto-provision from ZydusApp if user was assigned module rights in ZydusApp
      user = await provisionUserFromZydusApp([resolvedLoginId, resolvedEmpCode, sanitizedUsername]);
    }

    if (!user) {
      return response.forbidden(
        res,
        'Access denied: You have not been assigned permissions in Material Gate Pass. Please contact Administrator to assign permissions in ZydusApp.'
      );
    }

    if (user.status !== 'active') {
      return response.forbidden(res, 'Account is deactivated');
    }

    // Sync local password hash for offline/fallback caching
    try {
      const newHashed = await bcrypt.hash(password, 10);
      await prisma.user.update({
        where: { id: user.id },
        data: { password: newHashed, updatedAt: new Date() }
      });
    } catch (syncErr) {}

    return await issueUserSession(res, user);
  } catch (error) {
    return response.serverError(res, 'Internal server error', error);
  }
};

export const getMe = async (req, res) => {
  return response.success(res, 'User profile fetched successfully', req.user);
};
