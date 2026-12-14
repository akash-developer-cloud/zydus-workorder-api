import prisma from '../config/prisma.js';
import {
  WO_LEGACY_PRIVILEGED_CANCEL_USERNAMES,
  WO_PDF_DEFAULTS,
  WO_PERMISSIONS,
  WO_ZYDUS_SITE_MATCH_RULES
} from '../config/workOrderConfig.js';
import {
  fetchZydusSitesCatalog,
  fetchZydusSitesFromApi,
  fetchZydusUserModuleSites,
  syncZydusSitesToLocal
} from '../services/zydusAppService.js';
import { getZydusAppSites } from '../config/zydusappDb.js';

const LEGACY_PRIVILEGED_CANCEL_USERNAMES = new Set(WO_LEGACY_PRIVILEGED_CANCEL_USERNAMES);

const findMatchRule = ({ siteId = null, mstId = null, siteHeader = '', siteCode = '', siteName = '' } = {}) => {
  const numSiteId = siteId !== null && siteId !== undefined ? Number(siteId) : null;
  const numMstId = mstId !== null && mstId !== undefined ? Number(mstId) : null;
  const header = String(siteHeader || '').toUpperCase().trim();
  const code = String(siteCode || '').toUpperCase().trim();
  const name = String(siteName || '').toLowerCase().trim();

  for (const rule of WO_ZYDUS_SITE_MATCH_RULES) {
    if (
      (numMstId !== null && rule.mstId === numMstId) ||
      (numSiteId !== null && rule.siteId === numSiteId) ||
      (header && rule.headers.includes(header)) ||
      (code && rule.codes.includes(code)) ||
      (name && rule.nameIncludes.some((part) => name.includes(part)))
    ) {
      return rule;
    }
  }
  return null;
};

/**
 * Merge local site metadata (billingAddress, signatoryName) with central ZydusApp site data
 * (siteName, siteHeader, siteCode, siteLogo, mstId, siteId).
 */
export const mergeSiteWithCentral = (localSite, centralSite) => {
  const siteId = localSite?.siteId ?? centralSite?.siteId ?? null;
  const mstId = centralSite?.mstId ?? localSite?.mstId ?? null;
  const rule = findMatchRule({
    siteId,
    mstId,
    siteHeader: centralSite?.siteHeader,
    siteCode: centralSite?.siteCode,
    siteName: centralSite?.siteName
  });

  const siteCode =
    rule?.siteCode ||
    centralSite?.siteCode ||
    centralSite?.siteHeader ||
    (siteId !== null ? `SITE-${siteId}` : '');
  const siteName = centralSite?.siteName || rule?.fallbackName || siteCode;

  return {
    siteId,
    mstId,
    zydusSiteId: mstId,
    centralSiteId: centralSite?.siteId ?? siteId,
    siteName,
    siteCode,
    siteHeader: centralSite?.siteHeader || siteCode,
    siteLogo: centralSite?.siteLogo || null,
    headerImage: rule?.headerImage || WO_PDF_DEFAULTS.headerImage,
    billingAddress: localSite?.billingAddress ?? '',
    signatoryName: localSite?.signatoryName || WO_PDF_DEFAULTS.signatoryName
  };
};

/**
 * Build a lookup map of central ZydusApp sites indexed by mstId, central siteId, and legacy matched local siteId.
 */
export const getCentralSiteLookup = async (authHeader = null) => {
  const catalog = await fetchZydusSitesCatalog(authHeader).catch(() => []);
  const byMstId = new Map();
  const bySiteId = new Map();

  for (const cs of catalog) {
    if (cs.mstId !== null && cs.mstId !== undefined) byMstId.set(Number(cs.mstId), cs);
    if (cs.siteId !== null && cs.siteId !== undefined) bySiteId.set(Number(cs.siteId), cs);
    const rule = findMatchRule(cs);
    if (rule && !bySiteId.has(rule.siteId)) {
      bySiteId.set(rule.siteId, cs);
    }
  }

  return { catalog, byMstId, bySiteId };
};

export const resolveCentralSiteForLocal = (localSite, lookup) => {
  if (!localSite && !lookup) return null;
  const mstId = localSite?.mstId !== null && localSite?.mstId !== undefined ? Number(localSite.mstId) : null;
  const siteId = localSite?.siteId !== null && localSite?.siteId !== undefined ? Number(localSite.siteId) : null;

  let central = null;
  if (mstId !== null && lookup?.byMstId?.has(mstId)) {
    central = lookup.byMstId.get(mstId);
  } else if (siteId !== null && lookup?.bySiteId?.has(siteId)) {
    central = lookup.bySiteId.get(siteId);
  }
  return mergeSiteWithCentral(localSite, central);
};

export const hydrateSiteOnRecords = async (records, authHeader = null) => {
  const list = Array.isArray(records) ? records : [records].filter(Boolean);
  if (list.length === 0) return records;

  const lookup = await getCentralSiteLookup(authHeader);
  for (const rec of list) {
    if (rec?.site) {
      rec.site = resolveCentralSiteForLocal(rec.site, lookup);
    }
    if (rec?.workOrder?.site) {
      rec.workOrder.site = resolveCentralSiteForLocal(rec.workOrder.site, lookup);
    }
  }
  return records;
};

export const getPermissionSet = (user) => {
  if (!user || !Array.isArray(user.permissions)) return new Set();
  return new Set(
    user.permissions
      .map((p) => String(p || '').trim().toUpperCase())
      .filter(Boolean)
  );
};

export const hasCentralPermission = (user, ...names) => {
  if (!user) return false;
  if (user.isSuperAdmin) return true;
  const perms = getPermissionSet(user);
  if (perms.has('SUPER_ADMIN') || perms.has('ADMIN') || perms.has('ALL')) return true;
  return names.some((name) => perms.has(String(name || '').trim().toUpperCase()));
};

const hasAnyCrudPerm = (perms) =>
  perms.has(WO_PERMISSIONS.READ) ||
  perms.has(WO_PERMISSIONS.CREATE) ||
  perms.has(WO_PERMISSIONS.UPDATE) ||
  perms.has(WO_PERMISSIONS.DELETE);

export const hasWoRights = (user) => {
  if (!user) return false;
  if (user.isSuperAdmin) return true;
  const perms = getPermissionSet(user);
  if (perms.has('SUPER_ADMIN') || perms.has('ADMIN') || perms.has('ALL')) return true;
  if (
    perms.has(WO_PERMISSIONS.WO) ||
    perms.has(WO_PERMISSIONS.APPROVE) ||
    perms.has(WO_PERMISSIONS.CANCEL_APPROVED) ||
    perms.has(WO_PERMISSIONS.REPORTS_READ)
  ) {
    return true;
  }
  // If only GRN (without WO) is granted, restrict WO module access; otherwise allow generic CRUD fallback
  if (hasAnyCrudPerm(perms) && !perms.has(WO_PERMISSIONS.GRN)) {
    return true;
  }
  return Boolean(user.hasWoRights);
};

export const hasGrnAccess = (user) => {
  if (!user) return false;
  if (user.isSuperAdmin) return true;
  const perms = getPermissionSet(user);
  if (perms.has('SUPER_ADMIN') || perms.has('ADMIN') || perms.has('ALL')) return true;
  if (perms.has(WO_PERMISSIONS.GRN)) return true;
  // Backward-compatible fallback when user has generic CRUD but neither WO nor GRN was split yet
  if (hasAnyCrudPerm(perms) && !perms.has(WO_PERMISSIONS.WO)) {
    return user.canAccessGrn !== false;
  }
  return false;
};

export const canReadDoc = (user, domain = 'WO') => {
  const hasDomain = domain === 'GRN' ? hasGrnAccess(user) : hasWoRights(user);
  if (!hasDomain) return false;
  if (hasCentralPermission(user, WO_PERMISSIONS.READ)) return true;
  const perms = getPermissionSet(user);
  // If domain token (WO/GRN/WO_APPROVE) was granted without restricting CRUD, allow read
  return !hasAnyCrudPerm(perms);
};

export const canCreateDoc = (user, domain = 'WO') => {
  const hasDomain = domain === 'GRN' ? hasGrnAccess(user) : hasWoRights(user);
  if (!hasDomain) return false;
  return hasCentralPermission(user, WO_PERMISSIONS.CREATE);
};

export const canUpdateDoc = (user, domain = 'WO') => {
  const hasDomain = domain === 'GRN' ? hasGrnAccess(user) : hasWoRights(user);
  if (!hasDomain) return false;
  return hasCentralPermission(user, WO_PERMISSIONS.UPDATE);
};

export const canDeleteDoc = (user, domain = 'WO') => {
  const hasDomain = domain === 'GRN' ? hasGrnAccess(user) : hasWoRights(user);
  if (!hasDomain) return false;
  return hasCentralPermission(user, WO_PERMISSIONS.DELETE);
};

export const canApproveDoc = (user) => {
  if (!hasWoRights(user) && !hasGrnAccess(user)) return false;
  return hasCentralPermission(user, WO_PERMISSIONS.APPROVE);
};

export const canCancelPendingDoc = (user, domain = 'WO') => {
  const hasDomain = domain === 'GRN' ? hasGrnAccess(user) : hasWoRights(user);
  if (!hasDomain) return false;
  return hasCentralPermission(
    user,
    WO_PERMISSIONS.UPDATE,
    WO_PERMISSIONS.DELETE,
    WO_PERMISSIONS.CANCEL_APPROVED
  );
};

export const canCancelApprovedDoc = (user) => {
  if (!user) return false;
  if (!hasWoRights(user) && !hasGrnAccess(user)) return false;
  if (hasCentralPermission(user, WO_PERMISSIONS.CANCEL_APPROVED)) return true;
  return LEGACY_PRIVILEGED_CANCEL_USERNAMES.has(String(user.username || '').trim());
};

export const canReadReports = (user) => {
  if (!user) return false;
  return hasCentralPermission(user, WO_PERMISSIONS.REPORTS_READ);
};

const matchExistingSiteRow = (zydusSite, allSites) => {
  if (!zydusSite) return null;

  const mstId = zydusSite.mstId ?? zydusSite.zydusSiteId;
  if (mstId !== null && mstId !== undefined && mstId !== '') {
    const numMstId = Number(mstId);
    if (Number.isFinite(numMstId)) {
      const byMst = allSites.find((s) => s.mstId === numMstId);
      if (byMst) return byMst;
    }
  }

  const businessId = zydusSite.hisSiteId ?? zydusSite.siteId;
  if (businessId !== null && businessId !== undefined && businessId !== '') {
    const numId = Number(businessId);
    if (Number.isFinite(numId)) {
      const byId = allSites.find((s) => s.siteId === numId);
      if (byId) return byId;
    }
  }

  const rule = findMatchRule({
    siteId: businessId,
    mstId,
    siteHeader: zydusSite.siteHeader,
    siteCode: zydusSite.siteCode,
    siteName: zydusSite.siteName
  });
  if (rule) {
    return allSites.find((s) => s.siteId === rule.siteId) || null;
  }

  return null;
};

const syncDynamicZydusSites = async (zydusSites = []) => {
  if (!Array.isArray(zydusSites) || zydusSites.length === 0) {
    return [];
  }

  const existingSites = await prisma.site.findMany({
    orderBy: { siteId: 'asc' }
  });

  const usedMstIds = new Set(existingSites.map((s) => s.mstId).filter((id) => id !== null && id !== undefined));
  const resolved = new Map();

  for (const zs of zydusSites) {
    const mstId = Number.isFinite(Number(zs.mstId ?? zs.zydusSiteId))
      ? Number(zs.mstId ?? zs.zydusSiteId)
      : null;

    let siteRow = matchExistingSiteRow(zs, existingSites);

    if (siteRow) {
      if (mstId !== null && siteRow.mstId == null && !usedMstIds.has(mstId)) {
        siteRow = await prisma.site.update({
          where: { siteId: siteRow.siteId },
          data: { mstId }
        });
        usedMstIds.add(mstId);
      }
    } else {
      const targetSiteId = Number(zs.siteId ?? zs.hisSiteId ?? zs.mstId ?? zs.zydusSiteId ?? zs.id);
      if (!Number.isFinite(targetSiteId)) continue;

      const assignMstId = mstId !== null && !usedMstIds.has(mstId) ? mstId : null;
      siteRow = await prisma.site.upsert({
        where: { siteId: targetSiteId },
        update: assignMstId !== null ? { mstId: assignMstId } : {},
        create: {
          siteId: targetSiteId,
          mstId: assignMstId,
          billingAddress: '',
          signatoryName: WO_PDF_DEFAULTS.signatoryName
        }
      });
      if (assignMstId !== null) usedMstIds.add(assignMstId);
      existingSites.push(siteRow);
    }

    if (siteRow) {
      resolved.set(siteRow.siteId, mergeSiteWithCentral(siteRow, zs));
    }
  }

  return Array.from(resolved.values());
};

/**
 * Fetch live sites for the current user dynamically from ZydusApp (WORKORDER module).
 */
export const resolveAllowedSites = async (user, { excludeSiteId = null, authHeader = null } = {}) => {
  let dynamicZydusSites = [];

  if (user?.isSuperAdmin) {
    const apiSites = await fetchZydusSitesFromApi(authHeader).catch(() => []);
    if (Array.isArray(apiSites) && apiSites.length > 0) {
      dynamicZydusSites = syncZydusSitesToLocal(apiSites);
    } else {
      const dbSites = await getZydusAppSites().catch(() => []);
      if (Array.isArray(dbSites) && dbSites.length > 0) {
        dynamicZydusSites = syncZydusSitesToLocal(dbSites);
      }
    }
  } else {
    if (Array.isArray(user?.sites) && user.sites.length > 0) {
      dynamicZydusSites = user.sites;
    } else if (user) {
      dynamicZydusSites = await fetchZydusUserModuleSites(user, authHeader).catch(() => []);
    }
  }

  const syncedDynamic = await syncDynamicZydusSites(dynamicZydusSites);
  const allowedMap = new Map(syncedDynamic.map((s) => [s.siteId, s]));

  if (user?.isSuperAdmin && allowedMap.size === 0) {
    const [localSites, lookup] = await Promise.all([
      prisma.site.findMany({ orderBy: { siteId: 'asc' } }),
      getCentralSiteLookup(authHeader)
    ]);
    for (const s of localSites) {
      allowedMap.set(s.siteId, resolveCentralSiteForLocal(s, lookup));
    }
  }

  let allowed = Array.from(allowedMap.values());

  if (excludeSiteId !== null && excludeSiteId !== undefined && excludeSiteId !== '') {
    const excluded = Number(excludeSiteId);
    if (Number.isFinite(excluded)) {
      allowed = allowed.filter((s) => s.siteId !== excluded);
    }
  }

  return {
    sites: allowed,
    allowedSiteIds: allowed.map((s) => s.siteId)
  };
};

export const isSiteAllowed = (allowedSiteIds, siteId) => {
  const numeric = Number(siteId);
  return Number.isFinite(numeric) && allowedSiteIds.includes(numeric);
};
