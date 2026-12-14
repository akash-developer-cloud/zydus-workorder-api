import jwt from 'jsonwebtoken';
import pg from 'pg';
import bcrypt from 'bcryptjs';
import prisma from '../config/prisma.js';
import { getZydusAppSites, getZydusAppUserSites } from '../config/zydusappDb.js';

const { Pool } = pg;
const zydusPool = new Pool({
  connectionString:
    process.env.ZYDUSAPP_DATABASE_URL ||
    (process.env.NODE_ENV === 'production'
      ? 'postgresql://sampark:sampark@10.11.100.11:5432/samparkdb'
      : 'postgresql://postgres:123@localhost:5432/zydusapp')
});

const getZydusApiBaseUrl = () => {
  return process.env.ZYDUS_API_URL || 'http://localhost:8000/sampark-api';
};

const getModuleKeys = () => {
  const raw = process.env.ZYDUS_MODULE_KEYS || 'WORKORDER,SCM,MATERIAL_GRN_GATEPASS';
  return raw
    .split(',')
    .map((k) => k.trim().toUpperCase())
    .filter(Boolean);
};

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

    if (!res.ok) {
      console.warn(`[fetchZydusSitesFromApi] HTTP ${res.status}: ${res.statusText}`);
      return [];
    }

    const data = await res.json();
    if (data && data.status && Array.isArray(data.data)) {
      return data.data;
    }
    return [];
  } catch (error) {
    console.error('[fetchZydusSitesFromApi] Error connecting to ZydusApp API:', error.message);
    return [];
  }
};

export const fetchZydusUserProfileFromApi = async (token = null) => {
  try {
    if (!token) return null;
    const baseUrl = getZydusApiBaseUrl();
    const authHeader = token.startsWith('Bearer ') ? token : `Bearer ${token}`;

    const res = await fetch(`${baseUrl}/api/user/profile`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: authHeader
      }
    });

    if (!res.ok) return null;
    const data = await res.json();
    return data && data.status && data.data ? data.data : null;
  } catch (error) {
    console.error('[fetchZydusUserProfileFromApi] Error:', error.message);
    return null;
  }
};

export const fetchZydusUsersFromApi = async ({ search = '', page = 1, limit = 20, token = null } = {}) => {
  try {
    const baseUrl = getZydusApiBaseUrl();
    const activeToken = token
      ? (token.startsWith('Bearer ') ? token : `Bearer ${token}`)
      : `Bearer ${getSystemToken()}`;

    const queryParams = new URLSearchParams({
      page: String(page || 1),
      limit: String(limit || 20)
    });
    if (search && search.trim()) {
      queryParams.append('search', search.trim());
    }

    const res = await fetch(`${baseUrl}/api/user/list?${queryParams.toString()}`, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: activeToken
      }
    });

    if (!res.ok) return { total: 0, users: [] };

    const data = await res.json();
    if (data && data.status) {
      const userList = data.data?.data || (Array.isArray(data.data) ? data.data : []);
      const total = data.data?.total || data.total || userList.length;
      return {
        total,
        page: data.data?.page || page,
        limit: data.data?.limit || limit,
        users: userList
      };
    }
    return { total: 0, users: [] };
  } catch (error) {
    console.error('[fetchZydusUsersFromApi] Error:', error.message);
    return { total: 0, users: [] };
  }
};

export const syncZydusSitesToLocal = (zydusSites = []) => {
  const syncedList = [];

  for (const s of zydusSites) {
    const rawHeader = s.site_header || s.siteHeader || s.header || '';
    const rawName = s.site_name || s.siteName || s.name || '';
    const siteCode = s.site_code || s.siteCode || mapZydusHeaderToSiteCode(rawHeader, rawName);
    const zydusSiteId = s.id || s.site_id || s.siteId;
    const hisSiteId = s.site_id || s.siteId || null;

    syncedList.push({
      id: String(zydusSiteId),
      siteCode,
      siteName: rawName || siteCode,
      siteHeader: rawHeader || siteCode,
      zydusSiteId: Number(zydusSiteId),
      hisSiteId: hisSiteId ? Number(hisSiteId) : null
    });
  }

  syncedList.sort((a, b) => {
    if (a.siteCode === 'AHM') return -1;
    if (b.siteCode === 'AHM') return 1;
    return a.siteName.localeCompare(b.siteName);
  });

  return syncedList;
};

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

  const identifier = String(user.empCode || user.username || user.loginId || user.id || '').trim();
  if (!identifier) return [];

  try {
    const moduleKeys = getModuleKeys();
    const query = `
      SELECT DISTINCT s.id, s.site_id, s.site_name, s.site_header
      FROM user_module_permissions ump
      JOIN modules m ON ump.module_id = m.id
      JOIN mst_sites s ON ump.site_id = s.id
      JOIN users u ON ump.user_id = u.id
      WHERE (u.emp_id = $1 OR u.username = $1 OR u.id::text = $1)
        AND UPPER(m.module_key) = ANY($2::text[])
      ORDER BY s.site_name ASC
    `;
    const result = await zydusPool.query(query, [identifier, moduleKeys]);
    if (result.rows && result.rows.length > 0) {
      return syncZydusSitesToLocal(result.rows);
    }
  } catch (dbErr) {
    console.error('[fetchZydusUserModuleSites] ZydusApp DB query error:', dbErr.message);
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

export const fetchZydusModuleAssignedUsers = async () => {
  try {
    const moduleKeys = getModuleKeys();
    const query = `
      SELECT DISTINCT
        u.id as zydus_user_id,
        u.emp_id,
        u.username,
        u.full_name,
        u.email,
        u.mobile_number,
        u.emp_dept,
        u.his_dept
      FROM user_module_permissions ump
      JOIN modules m ON ump.module_id = m.id
      JOIN users u ON ump.user_id = u.id
      WHERE UPPER(m.module_key) = ANY($1::text[])
      ORDER BY u.full_name ASC
    `;
    const res = await zydusPool.query(query, [moduleKeys]);
    return res.rows || [];
  } catch (err) {
    console.error('[fetchZydusModuleAssignedUsers] Error:', err);
    return [];
  }
};

export const fetchZydusUserPermissions = async (user) => {
  if (!user) return ['WO', 'GRN'];

  if (user.isSuperAdmin) {
    return ['SUPER_ADMIN', 'ALL', 'WO', 'GRN', 'CREATE', 'UPDATE', 'DELETE', 'READ'];
  }

  const identifier = String(user.empCode || user.username || user.loginId || user.id || '').trim();
  if (!identifier) return ['WO', 'GRN'];

  try {
    const moduleKeys = getModuleKeys();
    const query = `
      SELECT DISTINCT p.permission_name
      FROM user_module_permissions ump
      JOIN modules m ON ump.module_id = m.id
      JOIN users u ON ump.user_id = u.id
      LEFT JOIN permissions p ON ump.permission_id = p.id
      WHERE (u.emp_id = $1 OR u.username = $1 OR u.id::text = $1)
        AND UPPER(m.module_key) = ANY($2::text[])
    `;
    const result = await zydusPool.query(query, [identifier, moduleKeys]);
    if (result.rows && result.rows.length > 0) {
      const perms = [
        ...new Set(
          result.rows
            .map((r) => String(r.permission_name || '').trim().toUpperCase())
            .filter(Boolean)
        )
      ];
      return perms.length > 0 ? perms : ['WO', 'GRN'];
    }

    // Check if central auth grants SUPER_ADMIN / ADMIN via user_roles
    const roleQuery = `
      SELECT DISTINCT UPPER(r.name) AS role_name
      FROM users u
      JOIN user_roles ur ON ur.user_id = u.id
      JOIN roles r ON ur.role_id = r.id
      WHERE (u.emp_id = $1 OR u.username = $1 OR u.id::text = $1)
        AND UPPER(r.name) IN ('SUPER_ADMIN', 'ADMIN')
    `;
    const roleRes = await zydusPool.query(roleQuery, [identifier]);
    if (roleRes.rows && roleRes.rows.length > 0) {
      const roleNames = roleRes.rows.map((r) => r.role_name);
      if (roleNames.includes('SUPER_ADMIN')) {
        return ['SUPER_ADMIN', 'ALL', 'WO', 'GRN', 'CREATE', 'UPDATE', 'DELETE', 'READ'];
      }
      if (roleNames.includes('ADMIN')) {
        return ['ADMIN', 'WO', 'GRN', 'CREATE', 'UPDATE', 'DELETE', 'READ'];
      }
    }
  } catch (err) {
    console.error('[fetchZydusUserPermissions] Error:', err.message);
  }

  return ['WO', 'GRN'];
};

export const verifyAndFetchZydusModuleUser = async (identifiers = []) => {
  try {
    const candidateList = (Array.isArray(identifiers) ? identifiers : [identifiers])
      .map((c) => String(c || '').trim())
      .filter(Boolean);

    if (candidateList.length === 0) return null;

    const moduleKeys = getModuleKeys();
    const modQuery = `
      SELECT DISTINCT
        u.id as zydus_user_id,
        u.emp_id,
        u.username,
        u.full_name,
        u.email,
        u.emp_dept,
        u.is_active,
        p.permission_name,
        r.name as role_name
      FROM users u
      JOIN user_module_permissions ump ON ump.user_id = u.id
      JOIN modules m ON ump.module_id = m.id
      LEFT JOIN permissions p ON ump.permission_id = p.id
      LEFT JOIN user_roles ur ON ur.user_id = u.id
      LEFT JOIN roles r ON ur.role_id = r.id
      WHERE (u.emp_id = ANY($1::text[]) OR u.username = ANY($1::text[]) OR u.id::text = ANY($1::text[]))
        AND UPPER(m.module_key) = ANY($2::text[])
        AND (u.is_active = true OR u.is_active IS NULL)
      LIMIT 1;
    `;
    const res = await zydusPool.query(modQuery, [candidateList, moduleKeys]);
    if (res.rows && res.rows.length > 0) {
      return res.rows[0];
    }

    const adminQuery = `
      SELECT DISTINCT
        u.id as zydus_user_id,
        u.emp_id,
        u.username,
        u.full_name,
        u.email,
        u.emp_dept,
        u.is_active,
        r.name as role_name
      FROM users u
      JOIN user_roles ur ON ur.user_id = u.id
      JOIN roles r ON ur.role_id = r.id
      WHERE (u.emp_id = ANY($1::text[]) OR u.username = ANY($1::text[]) OR u.id::text = ANY($1::text[]))
        AND UPPER(r.name) IN ('SUPER_ADMIN', 'ADMIN')
        AND (u.is_active = true OR u.is_active IS NULL)
      LIMIT 1;
    `;
    const adminRes = await zydusPool.query(adminQuery, [candidateList]);
    if (adminRes.rows && adminRes.rows.length > 0) {
      return adminRes.rows[0];
    }

    return null;
  } catch (err) {
    console.error('[verifyAndFetchZydusModuleUser] Error querying ZydusApp DB:', err.message);
    return null;
  }
};

export const provisionUserFromZydusApp = async (identifiers = []) => {
  try {
    const candidateList = (Array.isArray(identifiers) ? identifiers : [identifiers])
      .map((c) => String(c || '').trim())
      .filter(Boolean);

    if (candidateList.length === 0) return null;

    const zydusData = await verifyAndFetchZydusModuleUser(candidateList);
    if (!zydusData) return null;

    const username = String(zydusData.username || zydusData.emp_id).trim();
    const empCode = zydusData.emp_id ? String(zydusData.emp_id).trim() : null;
    if (!username) return null;

    let localUser = await prisma.user.findFirst({
      where: {
        OR: [
          { username: { equals: username, mode: 'insensitive' } },
          ...(empCode ? [{ empCode: { equals: empCode, mode: 'insensitive' } }] : [])
        ]
      }
    });

    const isSuperAdmin =
      String(zydusData.role_name || '').trim().toUpperCase() === 'SUPER_ADMIN' ||
      String(zydusData.permission_name || '').trim().toUpperCase() === 'SUPER_ADMIN';

    if (!localUser) {
      const placeholderPassword = await bcrypt.hash(
        `HINAI_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`,
        10
      );

      localUser = await prisma.user.create({
        data: {
          username,
          empCode: empCode || null,
          name: zydusData.full_name || username,
          email: zydusData.email && zydusData.email.trim() ? zydusData.email.trim() : null,
          department: zydusData.emp_dept ? String(zydusData.emp_dept) : null,
          password: placeholderPassword,
          isSuperAdmin,
          canCancelApproved: isSuperAdmin,
          status: 'active'
        }
      });
    } else {
      localUser = await prisma.user.update({
        where: { id: localUser.id },
        data: {
          name: zydusData.full_name || localUser.name,
          email: zydusData.email && zydusData.email.trim() ? zydusData.email.trim() : localUser.email,
          isSuperAdmin: localUser.isSuperAdmin || isSuperAdmin,
          status: 'active'
        }
      });
    }

    return localUser;
  } catch (err) {
    console.error('[provisionUserFromZydusApp] Error auto-provisioning user:', err.message);
    return null;
  }
};
