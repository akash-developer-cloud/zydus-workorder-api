import jwt from 'jsonwebtoken';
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

export const authenticateToken = async (req, res, next) => {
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
    const decoded = jwt.verify(
      token,
      process.env.JWT_SECRET || 'f8e58beca9b6aee6f4e2efa97a3880856d87da7bb1a98d25db1fdc89645dc2da'
    );

    const identifiers = [
      decoded.id,
      decoded.username,
      decoded.userName,
      decoded.loginId,
      decoded.empCode,
      decoded.emp_code,
      decoded.employeeCode,
      decoded.empId
    ].filter(Boolean);

    const centralUser = await resolveZydusUser(identifiers);
    if (!centralUser) {
      return res.status(403).json({
        success: false,
        message: `Access denied: User is not configured in ZydusApp for ${ZYDUS_MODULE_KEY}.`
      });
    }

    if (centralUser.status !== 'active') {
      return res.status(403).json({ success: false, message: 'Invalid or inactive user account' });
    }

    const tokenIsSuperAdmin = Boolean(decoded.isSuperAdmin || decoded.role === 'SUPER_ADMIN');
    const isSuperAdmin = Boolean(centralUser.isSuperAdmin || tokenIsSuperAdmin);
    const hasAccess = isSuperAdmin || centralUser.hasModuleAccess;

    if (!hasAccess) {
      return res.status(403).json({
        success: false,
        message: `Access denied: You have not been assigned ${ZYDUS_MODULE_KEY} permissions in ZydusApp.`
      });
    }

    const effectiveUser = {
      ...centralUser,
      isSuperAdmin
    };

    const userSitesList = await fetchZydusUserModuleSites(effectiveUser, token);
    const defaultSite = userSitesList[0] || null;

    req.user = {
      id: effectiveUser.id,
      username: effectiveUser.username,
      email: effectiveUser.email,
      name: effectiveUser.name,
      isSuperAdmin,
      empCode: effectiveUser.empCode,
      department: effectiveUser.department,
      departmentId: effectiveUser.departmentId,
      mobileNo: effectiveUser.mobileNo,
      hasWoRights: hasWoRights(effectiveUser),
      canAccessGrn: hasGrnAccess(effectiveUser),
      canCreateWo: canCreateDoc(effectiveUser, 'WO'),
      canCreateGrn: canCreateDoc(effectiveUser, 'GRN'),
      canUpdateWo: canUpdateDoc(effectiveUser, 'WO'),
      canUpdateGrn: canUpdateDoc(effectiveUser, 'GRN'),
      canDelete: canDeleteDoc(effectiveUser, 'WO') || canDeleteDoc(effectiveUser, 'GRN'),
      canApprove: canApproveDoc(effectiveUser),
      canCancelPending: canCancelPendingDoc(effectiveUser, 'WO') || canCancelPendingDoc(effectiveUser, 'GRN'),
      canCancelApproved: canCancelApprovedDoc(effectiveUser),
      canReadReports: canReadReports(effectiveUser),
      permissions: effectiveUser.permissions,
      siteId: defaultSite?.siteId ?? defaultSite?.id ?? null,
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

export const requireSuperAdmin = (req, res, next) => {
  if (req.user && req.user.isSuperAdmin) {
    next();
  } else {
    res.status(403).json({ success: false, message: 'Super Admin access required' });
  }
};
