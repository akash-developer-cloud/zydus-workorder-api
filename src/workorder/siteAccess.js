import prisma from '../config/prisma.js';
import {
  WO_DEFAULT_RIGHTS,
  WO_LEGACY_PRIVILEGED_CANCEL_USERNAMES,
  WO_PDF_DEFAULTS,
  WO_ZYDUS_SITE_MATCH_RULES
} from '../config/workOrderConfig.js';
import {
  fetchZydusSitesFromApi,
  fetchZydusUserModuleSites,
  syncZydusSitesToLocal
} from '../services/zydusAppService.js';
import { getZydusAppSites } from '../config/zydusappDb.js';

const LEGACY_PRIVILEGED_CANCEL_USERNAMES = new Set(WO_LEGACY_PRIVILEGED_CANCEL_USERNAMES);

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
  if (perms.has('SUPER_ADMIN') || perms.has('ALL')) return true;
  return names.some((name) => perms.has(String(name || '').trim().toUpperCase()));
};

export const hasWoRights = (user) => {
  if (!user) return false;
  if (user.isSuperAdmin || hasCentralPermission(user, 'SUPER_ADMIN', 'ADMIN', 'ALL', 'WO')) return true;
  if (user.rights !== undefined && user.rights !== null) {
    return String(user.rights) === WO_DEFAULT_RIGHTS;
  }
  return true;
};

export const hasGrnAccess = (user) => {
  if (!hasWoRights(user)) return false;
  if (user.isSuperAdmin || hasCentralPermission(user, 'ADMIN', 'SUPER_ADMIN', 'ALL', 'GRN')) return true;
  const perms = getPermissionSet(user);
  const hasGenericCrud =
    perms.has('READ') || perms.has('CREATE') || perms.has('UPDATE') || perms.has('DELETE');
  if (perms.has('WO') && !perms.has('GRN') && !hasGenericCrud) {
    return false;
  }
  if (user.canAccessGrn === false) return false;
  return true;
};

export const canCancelApprovedDoc = (user) => {
  if (!hasWoRights(user)) return false;
  if (user.isSuperAdmin) return true;
  if (hasCentralPermission(user, 'CANCEL_APPROVED', 'SUPER_ADMIN', 'ADMIN', 'ALL')) return true;
  if (user.canCancelApproved === true) return true;
  return LEGACY_PRIVILEGED_CANCEL_USERNAMES.has(String(user.username || '').trim());
};

const matchExistingSiteRow = (zydusSite, allSites) => {
  if (!zydusSite) return null;
  const businessId = zydusSite.hisSiteId ?? zydusSite.siteId;
  if (businessId !== null && businessId !== undefined && businessId !== '') {
    const numId = Number(businessId);
    if (Number.isFinite(numId)) {
      const byId = allSites.find((s) => s.siteId === numId);
      if (byId) return byId;
    }
  }

  const header = String(zydusSite.siteHeader || '').toUpperCase().trim();
  const code = String(zydusSite.siteCode || '').toUpperCase().trim();
  const name = String(zydusSite.siteName || '').toLowerCase().trim();

  for (const rule of WO_ZYDUS_SITE_MATCH_RULES) {
    const matched =
      rule.headers.includes(header) ||
      rule.codes.includes(code) ||
      rule.nameIncludes.some((part) => name.includes(part));
    if (matched) {
      return allSites.find((s) => s.siteId === rule.siteId) || null;
    }
  }
  return null;
};

/**
 * Derive a clean short siteCode for new dynamic ZydusApp sites.
 */
const deriveSiteCode = (zs, fallbackSiteId) => {
  const raw = String(zs.siteCode || zs.siteHeader || '').trim();
  if (raw) return raw.slice(0, 20);
  const name = String(zs.siteName || '').trim();
  if (name) return name.slice(0, 20).toUpperCase();
  return `SITE-${fallbackSiteId}`;
};

/**
 * Sync dynamic ZydusApp site list into local `site` table (preserving existing
 * PDF metadata like headerImage/billingAddress/signatoryName, and auto-creating
 * any newly added ZydusApp sites).
 */
const syncDynamicZydusSites = async (zydusSites = []) => {
  if (!Array.isArray(zydusSites) || zydusSites.length === 0) {
    return [];
  }

  const existingSites = await prisma.site.findMany({
    where: { status: 'Active' },
    orderBy: { id: 'asc' }
  });

  const resolved = new Map();

  for (const zs of zydusSites) {
    let siteRow = matchExistingSiteRow(zs, existingSites);

    if (siteRow) {
      // Keep siteCode / PDF metadata if already configured, sync siteName if changed
      if (zs.siteName && zs.siteName !== siteRow.siteName) {
        siteRow = await prisma.site.update({
          where: { id: siteRow.id },
          data: { siteName: zs.siteName }
        });
      }
    } else {
      const targetSiteId = Number(zs.hisSiteId || zs.siteId || zs.zydusSiteId || zs.id);
      if (!Number.isFinite(targetSiteId)) continue;

      const derivedCode = deriveSiteCode(zs, targetSiteId);
      siteRow = await prisma.site.upsert({
        where: { siteId: targetSiteId },
        update: {
          siteName: zs.siteName || derivedCode,
          status: 'Active'
        },
        create: {
          siteId: targetSiteId,
          siteName: zs.siteName || derivedCode,
          siteCode: derivedCode,
          headerImage: WO_PDF_DEFAULTS.headerImage,
          billingAddress: '',
          signatoryName: WO_PDF_DEFAULTS.signatoryName,
          status: 'Active'
        }
      });
      existingSites.push(siteRow);
    }

    if (siteRow) {
      resolved.set(siteRow.siteId, {
        ...siteRow,
        zydusSiteId: zs.zydusSiteId ?? Number(zs.id) ?? null,
        hisSiteId: zs.hisSiteId ?? siteRow.siteId,
        siteHeader: zs.siteHeader || siteRow.siteCode
      });
    }
  }

  return Array.from(resolved.values());
};

/**
 * Fetch live sites for the current user dynamically from ZydusApp (API -> DB fallback),
 * plus any local privilege_site assignments.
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

  // Also include local privilege_site assignments if configured
  if (user?.id && !user?.isSuperAdmin) {
    const privRows = await prisma.privilegeSite.findMany({
      where: { userId: user.id },
      include: { site: true }
    });
    for (const row of privRows) {
      if (row.site && row.site.status === 'Active' && !allowedMap.has(row.site.siteId)) {
        allowedMap.set(row.site.siteId, row.site);
      }
    }
  }

  // Fallback to local site table for Super Admin only if ZydusApp was completely unreachable
  if (user?.isSuperAdmin && allowedMap.size === 0) {
    const localSites = await prisma.site.findMany({
      where: { status: 'Active' },
      orderBy: { id: 'asc' }
    });
    for (const s of localSites) {
      allowedMap.set(s.siteId, s);
    }
  }

  let allowed = Array.from(allowedMap.values());

  if (excludeSiteId !== null && excludeSiteId !== undefined && excludeSiteId !== '') {
    const exId = Number(excludeSiteId);
    if (Number.isFinite(exId)) {
      allowed = allowed.filter((s) => s.siteId !== exId);
    }
  }

  return {
    sites: allowed,
    allowedSiteIds: allowed.map((s) => s.siteId)
  };
};

export const isSiteAllowed = (allowedSiteIds, siteId) => {
  const sid = Number(siteId);
  return Number.isFinite(sid) && allowedSiteIds.includes(sid);
};
