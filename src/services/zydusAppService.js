import jwt from 'jsonwebtoken';
import pg from 'pg';
import { getZydusAppSites, getZydusAppUserSites } from '../config/zydusappDb.js';
import { WO_PERMISSIONS } from '../config/workOrderConfig.js';

const ALL_WORKORDER_PERMISSIONS = [
  'SUPER_ADMIN',
  'ADMIN',
  'ALL',
  WO_PERMISSIONS.CREATE,
  WO_PERMISSIONS.READ,
  WO_PERMISSIONS.UPDATE,
  WO_PERMISSIONS.DELETE,
  WO_PERMISSIONS.WO,
  WO_PERMISSIONS.GRN,
  WO_PERMISSIONS.APPROVE,
  WO_PERMISSIONS.CANCEL_APPROVED,
  WO_PERMISSIONS.REPORTS_READ
];

const ADMIN_DEFAULT_WORKORDER_PERMISSIONS = [
  'ADMIN',
  WO_PERMISSIONS.CREATE,
  WO_PERMISSIONS.READ,
  WO_PERMISSIONS.UPDATE,
  WO_PERMISSIONS.DELETE,
  WO_PERMISSIONS.WO,
  WO_PERMISSIONS.GRN,
  WO_PERMISSIONS.APPROVE,
  WO_PERMISSIONS.REPORTS_READ
];

const { Pool } = pg;
const zydusPool = new Pool({
  connectionString:
    process.env.ZYDUSAPP_DATABASE_URL ||
    (process.env.NODE_ENV === 'production'
      ? 'postgresql://sampark:sampark@10.11.100.11:5432/samparkdb'
      : 'postgresql://postgres:123@localhost:5432/zydusapp'),
  allowExitOnIdle: true
});

const getZydusApiBaseUrl = () => {
  return process.env.ZYDUS_API_URL || 'http://localhost:8000/sampark-api';
};

export const ZYDUS_MODULE_KEY = (process.env.ZYDUS_MODULE_KEYS || 'WORKORDER').split(',')[0].trim().toUpperCase() || 'WORKORDER';

const getSystemToken = () => {
  const secret = process.env.JWT_SECRET || 'f8e58beca9b6aee6f4e2efa97a3880856d87da7bb1a98d25db1fdc89645dc2da';
  return jwt.sign(
    { id: 1, username: 'admin', isSuperAdmin: true },
    secret,
    { expiresIn: '2h' }
  );
};

export const mapZydusHeaderToSiteCode = (header = '', name = '') => {
  const h = String(header || '').trim().toUpperCase();
  const n = String(name || '').trim().toUpperCase();

  if (h === 'ZHAH' || n.includes('AHMEDABAD')) return 'AHM';
  if (h === 'ZHVH' || n.includes('VADODARA')) return 'VAD';
  if (h === 'ZHAN' || n.includes('ANAND')) return 'AND';
  if (h === 'ZHCH' || n.includes('CANCER')) return 'AHM/ZCH';
  if (h === 'ZHSH' || n.includes('SITAPUR')) return 'ZSH';
  if (h === 'ZHSU' || n.includes('SURAT')) return 'ZHSU';

  return h || 'AHM';
};

export const fetchZydusSitesFromApi = async (token = null) => {
  try {
    const baseUrl = getZydusApiBaseUrl();
    const activeToken = token
      ? (token.startsWith('Bearer ') ? token : `Bearer ${token}`)
      : `Bearer ${getSystemToken()}`;

    const res = await fetch(`${baseUrl}/api/site/list`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: activeToken
      }
    });

    if (!res.ok) return [];
    const data = await res.json();
    return data && data.status && Array.isArray(data.data) ? data.data : [];
  } catch (error) {
    console.error('[fetchZydusSitesFromApi] Error connecting to ZydusApp API:', error.message);
    return [];
  }
};

export const syncZydusSitesToLocal = (zydusSites = []) => {
  const syncedList = [];

  for (const s of zydusSites) {
    const rawHeader = s.site_header || s.siteHeader || s.header || '';
    const rawName = s.site_name || s.siteName || s.name || '';
    const siteCode = s.site_code || s.siteCode || mapZydusHeaderToSiteCode(rawHeader, rawName);
    const rawMstId = s.mstId ?? s.id;
    const mstId = Number.isFinite(Number(rawMstId)) ? Number(rawMstId) : null;
    const rawSiteId = s.hisSiteId ?? s.site_id ?? s.siteId ?? mstId;
    const siteId = Number.isFinite(Number(rawSiteId)) ? Number(rawSiteId) : null;
    const siteLogo = s.site_logo || s.siteLogo || null;

    syncedList.push({
      id: String(mstId ?? siteId),
      mstId,
      siteId,
      siteCode,
      siteName: rawName || siteCode,
      siteHeader: rawHeader || siteCode,
      siteLogo,
      zydusSiteId: mstId,
      hisSiteId: siteId
    });
  }

  syncedList.sort((a, b) => {
    if (a.siteCode === 'AHM') return -1;
    if (b.siteCode === 'AHM') return 1;
    return a.siteName.localeCompare(b.siteName);
  });

  return syncedList;
};

let cachedCentralSites = { data: [], expiresAt: 0 };

/**
 * Fetch central sites catalog from ZydusApp (mst_sites / API) with short-lived cache.
 */
export const fetchZydusSitesCatalog = async (token = null, { forceRefresh = false } = {}) => {
  const now = Date.now();
  if (!forceRefresh && cachedCentralSites.data.length > 0 && cachedCentralSites.expiresAt > now) {
    return cachedCentralSites.data;
  }

  let rows = await getZydusAppSites().catch(() => []);
  if (!Array.isArray(rows) || rows.length === 0) {
    rows = await fetchZydusSitesFromApi(token).catch(() => []);
  }

  const normalized = syncZydusSitesToLocal(rows || []);
  if (normalized.length > 0) {
    cachedCentralSites = { data: normalized, expiresAt: now + 15000 };
  }
  return normalized;
};

/**
 * Fetch sites assigned to user in ZydusApp strictly for module_key = WORKORDER.
 * SUPER_ADMIN gets all active sites from ZydusApp.
 */
export const fetchZydusUserModuleSites = async (user, token = null) => {
  if (!user) return [];

  if (user.isSuperAdmin) {
    const allSites = await fetchZydusSitesFromApi(token);
    if (allSites && allSites.length > 0) {
      return syncZydusSitesToLocal(allSites);
    }
    const dbSites = await getZydusAppSites().catch(() => []);
    return syncZydusSitesToLocal(dbSites);
  }

  const identifier = String(user.empCode || user.username || user.id || '').trim();
  if (!identifier) return [];

  try {
    const query = `
      SELECT DISTINCT s.id, s.site_id, s.site_name, s.site_header, s.site_logo
      FROM user_module_permissions ump
      JOIN modules m ON ump.module_id = m.id
      JOIN mst_sites s ON ump.site_id = s.id
      JOIN users u ON ump.user_id = u.id
      WHERE (LOWER(u.emp_id) = LOWER($1) OR LOWER(u.username) = LOWER($1) OR u.id::text = $1)
        AND UPPER(m.module_key) = $2
      ORDER BY s.site_name ASC
    `;
    const result = await zydusPool.query(query, [identifier, ZYDUS_MODULE_KEY]);
    if (result.rows && result.rows.length > 0) {
      return syncZydusSitesToLocal(result.rows);
    }
  } catch (dbErr) {
    console.error('[fetchZydusUserModuleSites] ZydusApp DB query error:', dbErr.message);
  }

  // Fallback for users with global ADMIN role if no explicit row per site was attached
  if (Array.isArray(user.permissions) && user.permissions.includes('ADMIN')) {
    const allSites = await getZydusAppSites().catch(() => []);
    return syncZydusSitesToLocal(allSites);
  }

  try {
    const dbUserSites = await getZydusAppUserSites(identifier);
    if (dbUserSites && dbUserSites.length > 0) {
      return syncZydusSitesToLocal(dbUserSites);
    }
  } catch (err) {
    console.error('[fetchZydusUserModuleSites] Fallback error:', err.message);
  }

  return [];
};

/**
 * Fetch permission names assigned to a user in ZydusApp for module WORKORDER.
 */
export const fetchZydusUserPermissions = async (user) => {
  if (!user) return [];

  if (user.isSuperAdmin) {
    return ALL_WORKORDER_PERMISSIONS;
  }

  const identifier = String(user.empCode || user.username || user.id || '').trim();
  if (!identifier) return [];

  try {
    const query = `
      SELECT DISTINCT UPPER(p.permission_name) AS permission_name
      FROM user_module_permissions ump
      JOIN modules m ON ump.module_id = m.id
      JOIN users u ON ump.user_id = u.id
      JOIN permissions p ON ump.permission_id = p.id
      WHERE (LOWER(u.emp_id) = LOWER($1) OR LOWER(u.username) = LOWER($1) OR u.id::text = $1)
        AND UPPER(m.module_key) = $2
    `;
    const result = await zydusPool.query(query, [identifier, ZYDUS_MODULE_KEY]);
    const perms = (result.rows || [])
      .map((r) => String(r.permission_name || '').trim().toUpperCase())
      .filter(Boolean);

    const roleQuery = `
      SELECT DISTINCT UPPER(r.name) AS role_name
      FROM users u
      JOIN user_roles ur ON ur.user_id = u.id
      JOIN roles r ON ur.role_id = r.id
      WHERE (LOWER(u.emp_id) = LOWER($1) OR LOWER(u.username) = LOWER($1) OR u.id::text = $1)
        AND (r.deleted_at IS NULL)
    `;
    const roleRes = await zydusPool.query(roleQuery, [identifier]);
    const roleNames = (roleRes.rows || []).map((r) => r.role_name).filter(Boolean);

    if (roleNames.includes('SUPER_ADMIN')) {
      return ALL_WORKORDER_PERMISSIONS;
    }
    if (roleNames.includes('ADMIN')) {
      return [...new Set([...perms, ...ADMIN_DEFAULT_WORKORDER_PERMISSIONS])];
    }

    return [...new Set(perms)];
  } catch (err) {
    console.error('[fetchZydusUserPermissions] Error:', err.message);
    return [];
  }
};

/**
 * Resolve user directly from centralized ZydusApp DB (no local users table).
 */
export const resolveZydusUser = async (identifiers = [], { includePassword = false } = {}) => {
  try {
    const candidateList = (Array.isArray(identifiers) ? identifiers : [identifiers])
      .map((c) => String(c || '').trim())
      .filter(Boolean);

    if (candidateList.length === 0) return null;

    const lowerCandidates = candidateList.map((c) => c.toLowerCase());

    const userQuery = `
      SELECT
        u.id::text AS id,
        u.username,
        u.emp_id,
        u.full_name,
        u.email,
        u.mobile_number,
        COALESCE(d.his_dept_name, d2.his_dept_name, u.emp_dept) AS dept_name,
        u.his_dept,
        u.is_active,
        u.status
        ${includePassword ? ', u.password' : ''}
      FROM users u
      LEFT JOIN his_dept d ON u.his_dept = d.id AND d.deleted_at IS NULL
      LEFT JOIN his_dept d2 ON (d.id IS NULL AND CAST(u.emp_dept AS TEXT) = CAST(d2.his_dept_id AS TEXT) AND d2.deleted_at IS NULL)
      WHERE (
        u.id::text = ANY($1::text[])
        OR LOWER(COALESCE(u.username, '')) = ANY($2::text[])
        OR LOWER(COALESCE(u.emp_id, '')) = ANY($2::text[])
      )
        AND u.deleted_at IS NULL
      LIMIT 1;
    `;
    const userRes = await zydusPool.query(userQuery, [candidateList, lowerCandidates]);
    if (!userRes.rows || userRes.rows.length === 0) {
      return null;
    }

    const u = userRes.rows[0];
    const isActive = u.is_active !== false && String(u.status || 'active').toLowerCase() !== 'inactive';

    // Fetch central roles for user
    const roleQuery = `
      SELECT DISTINCT UPPER(r.name) AS role_name
      FROM user_roles ur
      JOIN roles r ON ur.role_id = r.id
      WHERE ur.user_id::text = $1 AND r.deleted_at IS NULL
    `;
    const roleRes = await zydusPool.query(roleQuery, [u.id]);
    const roleNames = (roleRes.rows || []).map((r) => r.role_name).filter(Boolean);

    // Fetch module permissions for WORKORDER
    const permQuery = `
      SELECT DISTINCT UPPER(p.permission_name) AS permission_name
      FROM user_module_permissions ump
      JOIN modules m ON ump.module_id = m.id
      LEFT JOIN permissions p ON ump.permission_id = p.id
      WHERE ump.user_id::text = $1
        AND UPPER(m.module_key) = $2
    `;
    const permRes = await zydusPool.query(permQuery, [u.id, ZYDUS_MODULE_KEY]);
    const modPerms = (permRes.rows || [])
      .map((r) => String(r.permission_name || '').trim().toUpperCase())
      .filter(Boolean);

    const hasModuleRow = (permRes.rows || []).length > 0;
    const isSuperAdmin = roleNames.includes('SUPER_ADMIN') || modPerms.includes('SUPER_ADMIN');
    const isAdmin = isSuperAdmin || roleNames.includes('ADMIN') || modPerms.includes('ADMIN');

    const permissions = isSuperAdmin
      ? ALL_WORKORDER_PERMISSIONS
      : isAdmin
        ? [...new Set([...modPerms, ...ADMIN_DEFAULT_WORKORDER_PERMISSIONS])]
        : [...new Set(modPerms)];

    return {
      id: u.id,
      username: String(u.username || u.emp_id || u.id).trim(),
      empCode: u.emp_id ? String(u.emp_id).trim() : null,
      name: u.full_name || u.username,
      email: u.email || null,
      mobileNo: u.mobile_number || null,
      department: u.dept_name ? String(u.dept_name) : null,
      departmentId: u.his_dept ? String(u.his_dept) : null,
      isSuperAdmin,
      isAdmin,
      hasModuleAccess: isSuperAdmin || isAdmin || hasModuleRow,
      permissions,
      status: isActive ? 'active' : 'inactive',
      ...(includePassword ? { passwordHash: u.password || '' } : {})
    };
  } catch (err) {
    console.error('[resolveZydusUser] Error querying ZydusApp DB:', err.message);
    return null;
  }
};

/**
 * Batch-resolve user display objects (id, username, name, mobileNo) from zydusapp.users
 * so Work Orders, GRNs, PDFs, and Reports need no local users table.
 */
export const fetchZydusUsersByIds = async (rawIds = []) => {
  const uniqueIds = [...new Set((rawIds || []).map((v) => String(v || '').trim()).filter(Boolean))];
  const map = new Map();
  if (uniqueIds.length === 0) return map;

  try {
    const lowerIds = uniqueIds.map((v) => v.toLowerCase());
    const query = `
      SELECT id::text AS id, username, emp_id, full_name, mobile_number
      FROM users
      WHERE id::text = ANY($1::text[])
         OR LOWER(COALESCE(username, '')) = ANY($2::text[])
         OR LOWER(COALESCE(emp_id, '')) = ANY($2::text[])
    `;
    const res = await zydusPool.query(query, [uniqueIds, lowerIds]);
    for (const row of res.rows || []) {
      const profile = {
        id: row.id,
        username: row.username || row.emp_id || row.id,
        name: row.full_name || row.username || row.id,
        mobileNo: row.mobile_number || null
      };
      map.set(row.id, profile);
      if (row.username) map.set(String(row.username), profile);
      if (row.emp_id) map.set(String(row.emp_id), profile);
    }
  } catch (err) {
    console.error('[fetchZydusUsersByIds] Error querying ZydusApp DB:', err.message);
  }

  for (const id of uniqueIds) {
    if (!map.has(id)) {
      map.set(id, { id, username: id, name: id, mobileNo: null });
    }
  }

  return map;
};
