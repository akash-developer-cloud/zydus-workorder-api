import pg from 'pg';
import dotenv from 'dotenv';

dotenv.config();

const { Pool } = pg;

let zydusappPool;

if (process.env.NODE_ENV === 'production') {
  zydusappPool = new Pool({
    connectionString: "postgresql://sampark:sampark@10.11.100.11:5432/samparkdb",
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 5000,
    allowExitOnIdle: true
  });
} else {
  zydusappPool = new Pool({
    connectionString: "postgresql://postgres:123@localhost:5432/zydusapp?schema=public",
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 5000,
    allowExitOnIdle: true
  });
}
zydusappPool.on('error', (err) => {
  console.error('[ZydusApp DB Pool Error]:', err.message);
});

/**
 * Fetch active HIS departments from ZydusApp database
 * @param {string} search - Search query for department name or code
 * @param {number|string} siteId - Filter by mst_siteid if provided
 */
export const getZydusAppDepartments = async (search = '', siteId = null) => {
  try {
    let query = `
      SELECT 
        d.id,
        d.his_dept_id AS "hisDeptId",
        d.his_dept_name AS "deptName",
        d.dept_code AS "deptCode",
        d.mst_siteid AS "siteId",
        s.site_name AS "siteName",
        s.site_header AS "siteHeader"
      FROM his_dept d
      LEFT JOIN mst_sites s ON d.mst_siteid = s.id
      WHERE d.deleted_at IS NULL
    `;
    const params = [];

    if (search && search.trim()) {
      params.push(`%${search.trim()}%`);
      query += ` AND (d.his_dept_name ILIKE $${params.length} OR d.dept_code ILIKE $${params.length} OR CAST(d.his_dept_id AS TEXT) ILIKE $${params.length})`;
    }

    if (siteId && String(siteId).toLowerCase() !== 'all') {
      params.push(Number(siteId));
      query += ` AND d.mst_siteid = $${params.length}`;
    }

    query += ` ORDER BY d.his_dept_name ASC;`;

    const res = await zydusappPool.query(query, params);
    return res.rows;
  } catch (err) {
    console.error('[getZydusAppDepartments] DB Error:', err.message);
    throw err;
  }
};

/**
 * Map ZydusApp site header / name to clean Gate Pass siteCode
 */
export const mapZydusHeaderToSiteCode = (siteHeader = '', siteName = '') => {
  const h = String(siteHeader || '').toUpperCase().trim();
  const n = String(siteName || '').toLowerCase().trim();
  if (h === 'ZHAH' || h.includes('AH') || n.includes('ahmedabad')) return 'AHM';
  if (h === 'ZHVH' || h.includes('VH') || n.includes('vadodara')) return 'VAD';
  if (h === 'ZHAN' || h.includes('AN') || n.includes('anand')) return 'ANAND';
  return h.replace(/^ZH/, '') || h;
};

/**
 * Fetch all active sites from ZydusApp database mst_sites
 */
export const getZydusAppSites = async () => {
  try {
    const res = await zydusappPool.query(`
      SELECT 
        id, 
        site_id AS "siteId", 
        site_name AS "siteName", 
        site_header AS "siteHeader",
        site_logo AS "siteLogo"
      FROM mst_sites
      WHERE status = true
      ORDER BY id ASC;
    `);
    return res.rows;
  } catch (err) {
    console.error('[getZydusAppSites] DB Error:', err.message);
    throw err;
  }
};

/**
 * Fetch sites assigned to a user in ZydusApp database (from user_sites and mst_sites)
 * @param {string} identifier - username, employee code, or user UUID
 */
export const getZydusAppUserSites = async (identifier) => {
  try {
    if (!identifier || !String(identifier).trim()) return [];
    const cleanId = String(identifier).trim();

    // 1. Fetch multi-sites from user_sites table joined with mst_sites
    const res = await zydusappPool.query(`
      SELECT DISTINCT 
        s.id, 
        s.site_id AS "siteId", 
        s.site_name AS "siteName", 
        s.site_header AS "siteHeader",
        s.site_logo AS "siteLogo"
      FROM user_sites us
      JOIN mst_sites s ON us.site_id = s.id
      JOIN users u ON us.user_id = u.id
      WHERE (u.username ILIKE $1 OR u.emp_id ILIKE $1 OR CAST(u.id AS TEXT) = $1)
        AND s.status = true
      ORDER BY s.id ASC;
    `, [cleanId]);

    if (res.rows.length > 0) {
      return res.rows;
    }

    // 2. Fallback: if no multi-sites entries in user_sites, check primary emp_site_id from users table
    const fallbackRes = await zydusappPool.query(`
      SELECT 
        s.id, 
        s.site_id AS "siteId", 
        s.site_name AS "siteName", 
        s.site_header AS "siteHeader",
        s.site_logo AS "siteLogo"
      FROM users u
      JOIN mst_sites s ON u.emp_site_id = s.id
      WHERE (u.username ILIKE $1 OR u.emp_id ILIKE $1 OR CAST(u.id AS TEXT) = $1)
        AND s.status = true;
    `, [cleanId]);

    return fallbackRes.rows;
  } catch (err) {
    console.error('[getZydusAppUserSites] DB Error:', err.message);
    return [];
  }
};

/**
 * Search employee in ZydusApp database by employee code and optional department
 * @param {object} filter - { empCode, departmentId, siteId }
 */
export const searchZydusAppEmployee = async ({ empCode, departmentId, siteId }) => {
  try {
    if (!empCode || !empCode.trim()) {
      throw new Error('Employee code is required');
    }

    const cleanCode = empCode.trim();
    let query = `
      SELECT 
        u.id,
        u.full_name AS "fullName",
        u.username,
        u.emp_id AS "empCode",
        u.emp_dept AS "empDept",
        u.email,
        u.mobile_number AS "mobileNumber",
        u.is_active AS "isActive",
        COALESCE(d.id, d2.id) AS "deptUuid",
        COALESCE(d.his_dept_id, d2.his_dept_id, CAST(NULLIF(regexp_replace(u.emp_dept, '[^0-9]', '', 'g'), '') AS BIGINT)) AS "hisDeptId",
        COALESCE(d.his_dept_name, d2.his_dept_name) AS "deptName",
        COALESCE(d.dept_code, d2.dept_code) AS "deptCode",
        COALESCE(d.mst_siteid, d2.mst_siteid, u.emp_site_id) AS "mstSiteId",
        s.site_name AS "siteName",
        s.site_header AS "siteHeader"
      FROM users u
      LEFT JOIN his_dept d ON u.his_dept = d.id
      LEFT JOIN his_dept d2 ON (d.id IS NULL AND CAST(u.emp_dept AS TEXT) = CAST(d2.his_dept_id AS TEXT))
      LEFT JOIN mst_sites s ON s.id = COALESCE(d.mst_siteid, d2.mst_siteid, u.emp_site_id)
      WHERE u.deleted_at IS NULL
        AND (
          u.emp_id = $1 
          OR u.username ILIKE $1
          OR u.emp_id ILIKE $1
        )
    `;
    const params = [cleanCode];

    if (departmentId && String(departmentId).trim()) {
      const cleanDept = String(departmentId).trim();
      params.push(cleanDept);
      query += ` AND (
        CAST(d.his_dept_id AS TEXT) = $${params.length}
        OR u.emp_dept = $${params.length}
        OR d.his_dept_name ILIKE $${params.length}
        OR CAST(u.his_dept AS TEXT) = $${params.length}
      )`;
    }

    if (siteId && String(siteId).toLowerCase() !== 'all') {
      params.push(Number(siteId));
      query += ` AND (d.mst_siteid = $${params.length} OR u.emp_site_id = $${params.length})`;
    }

    query += ` ORDER BY u.is_active DESC LIMIT 10;`;

    const res = await zydusappPool.query(query, params);
    return res.rows;
  } catch (err) {
    console.error('[searchZydusAppEmployee] DB Error:', err.message);
    throw err;
  }
};

export default zydusappPool;
