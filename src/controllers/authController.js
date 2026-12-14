import https from 'https';
import axios from 'axios';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import response from '../utils/response.js';
import {
  ZYDUS_MODULE_KEY,
  fetchZydusUserModuleSites,
  resolveZydusUser
} from '../services/zydusAppService.js';
import {
  canApproveDoc,
  canCancelApprovedDoc,
  canCancelPendingDoc,
  canCreateDoc,
  canDeleteDoc,
  canReadReports,
  canUpdateDoc,
  hasGrnAccess,
  hasWoRights
} from '../workorder/siteAccess.js';

const httpsAgent = new https.Agent({
  rejectUnauthorized: false
});

const issueUserSession = async (res, user) => {
  let userSitesList = await fetchZydusUserModuleSites(user);
  if (!userSitesList) userSitesList = [];

  userSitesList.sort((a, b) => {
    if (a.siteCode === 'AHM') return -1;
    if (b.siteCode === 'AHM') return 1;
    return 0;
  });

  const defaultSite = userSitesList.length > 0
    ? {
        id: userSitesList[0].siteId ?? userSitesList[0].id,
        siteId: userSitesList[0].siteId ?? null,
        siteCode: userSitesList[0].siteCode,
        siteName: userSitesList[0].siteName
      }
    : null;

  const token = jwt.sign(
    {
      id: user.id,
      username: user.username,
      empCode: user.empCode,
      isSuperAdmin: user.isSuperAdmin,
      siteId: defaultSite?.siteId ?? defaultSite?.id,
      siteCode: defaultSite?.siteCode
    },
    process.env.JWT_SECRET || 'f8e58beca9b6aee6f4e2efa97a3880856d87da7bb1a98d25db1fdc89645dc2da',
    { expiresIn: process.env.JWT_EXPIRES_IN || '12h' }
  );

  const userProfile = {
    id: user.id,
    username: user.username,
    email: user.email,
    name: user.name,
    isSuperAdmin: user.isSuperAdmin,
    empCode: user.empCode || null,
    department: user.department || null,
    departmentId: user.departmentId || null,
    mobileNo: user.mobileNo || null,
    hasWoRights: hasWoRights(user),
    canAccessGrn: hasGrnAccess(user),
    canCreateWo: canCreateDoc(user, 'WO'),
    canCreateGrn: canCreateDoc(user, 'GRN'),
    canUpdateWo: canUpdateDoc(user, 'WO'),
    canUpdateGrn: canUpdateDoc(user, 'GRN'),
    canDelete: canDeleteDoc(user, 'WO') || canDeleteDoc(user, 'GRN'),
    canApprove: canApproveDoc(user),
    canCancelPending: canCancelPendingDoc(user, 'WO') || canCancelPendingDoc(user, 'GRN'),
    canCancelApproved: canCancelApprovedDoc(user),
    canReadReports: canReadReports(user),
    permissions: user.permissions,
    siteId: defaultSite?.siteId ?? defaultSite?.id ?? null,
    siteCode: defaultSite?.siteCode || null,
    siteName: defaultSite?.siteName || null,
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

    // 1. Check ZydusApp central user first (SUPER_ADMIN authenticates locally against ZydusApp password hash)
    const centralCandidate = await resolveZydusUser([sanitizedUsername], { includePassword: true });
    if (centralCandidate?.isSuperAdmin && centralCandidate.passwordHash) {
      const isMatch = await bcrypt.compare(password, centralCandidate.passwordHash);
      if (!isMatch) {
        return response.unauthorized(res, 'Invalid credentials');
      }
      if (centralCandidate.status !== 'active') {
        return response.forbidden(res, 'Account is deactivated');
      }
      const { passwordHash, ...safeUser } = centralCandidate;
      return await issueUserSession(res, safeUser);
    }

    // 2. Authenticate with HINAI API
    const himsCredentialUrl =
      process.env.HIMS_CREATE_CREDENTIAL_URL || 'https://hims.zhhrpl.in/live/portal/createUserCredential';
    const params = new URLSearchParams();
    params.append('userName', sanitizedUsername);
    params.append('password', password);

    let himsData = null;
    try {
      const himsResponse = await axios.post(himsCredentialUrl, params, {
        httpsAgent,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        timeout: 10000
      });
      himsData = himsResponse.data;
    } catch (himsError) {
      // Optional local fallback if ZydusApp user has local bcrypt password in dev
      if (centralCandidate?.passwordHash && (await bcrypt.compare(password, centralCandidate.passwordHash))) {
        if (centralCandidate.status !== 'active') {
          return response.forbidden(res, 'Account is deactivated');
        }
        if (!centralCandidate.hasModuleAccess) {
          return response.forbidden(
            res,
            `Access denied: You have not been assigned ${ZYDUS_MODULE_KEY} permissions in ZydusApp.`
          );
        }
        const { passwordHash, ...safeUser } = centralCandidate;
        return await issueUserSession(res, safeUser);
      }

      console.error('[HINAI Login Error]:', himsError.response?.data || himsError.message);
      return response.unauthorized(res, 'Invalid credentials');
    }

    if (!himsData || himsData.status !== 'success') {
      return response.unauthorized(res, 'Invalid credentials');
    }

    const resolvedLoginId = himsData?.loginId || himsData?.userName || sanitizedUsername;
    const resolvedEmpCode = himsData?.empCode || himsData?.empId || himsData?.employeeId || null;

    const zydusUser = await resolveZydusUser([resolvedLoginId, resolvedEmpCode, sanitizedUsername]);
    if (!zydusUser || !zydusUser.hasModuleAccess) {
      return response.forbidden(
        res,
        `Access denied: You have not been assigned ${ZYDUS_MODULE_KEY} permissions in ZydusApp.`
      );
    }

    if (zydusUser.status !== 'active') {
      return response.forbidden(res, 'Account is deactivated');
    }

    return await issueUserSession(res, zydusUser);
  } catch (error) {
    return response.serverError(res, 'Internal server error', error);
  }
};

export const getMe = async (req, res) => {
  return response.success(res, 'User profile fetched successfully', req.user);
};
