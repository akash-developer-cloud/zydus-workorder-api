import response from '../utils/response.js';
import {
  fetchZydusSitesFromApi,
  syncZydusSitesToLocal,
  fetchZydusUserModuleSites
} from '../services/zydusAppService.js';
import { getZydusAppSites } from '../config/zydusappDb.js';

export const getUserSites = async (req, res) => {
  try {
    const user = req.user;

    // Fast path: if user.sites already populated in auth middleware, return immediately
    if (user && Array.isArray(user.sites) && user.sites.length > 0) {
      return response.success(res, 'User sites fetched successfully', user.sites);
    }

    const authHeader = req.headers['authorization'];

    // 1. Fetch user sites strictly assigned with MATERIAL_GRN_GATEPASS module
    const userSites = await fetchZydusUserModuleSites(user, authHeader);
    if (userSites && userSites.length > 0) {
      return response.success(res, 'User sites fetched successfully', userSites);
    }

    // 2. If SUPER_ADMIN, fallback to all active sites
    if (user && user.role === 'SUPER_ADMIN') {
      const allZydusSites = await fetchZydusSitesFromApi(authHeader);
      if (allZydusSites && allZydusSites.length > 0) {
        const synced = syncZydusSitesToLocal(allZydusSites);
        return response.success(res, 'User sites fetched successfully from ZydusApp API', synced);
      }
      const dbSites = await getZydusAppSites().catch(() => []);
      return response.success(res, 'User sites fetched successfully', syncZydusSitesToLocal(dbSites));
    }

    // 3. User is not assigned any site for this module
    return response.success(res, 'No assigned sites found for this module', []);
  } catch (error) {
    console.error('[getUserSites] Error:', error);
    return response.success(res, 'No assigned sites found for this module', []);
  }
};

let cachedAllSites = null;
let cachedAllSitesExpiry = 0;

export const getAllSites = async (req, res) => {
  try {
    const now = Date.now();
    if (cachedAllSites && cachedAllSitesExpiry > now) {
      return response.success(res, 'Sites fetched successfully (cached)', cachedAllSites);
    }

    const authHeader = req.headers['authorization'];
    const allZydusSites = await fetchZydusSitesFromApi(authHeader);

    if (allZydusSites && allZydusSites.length > 0) {
      const synced = syncZydusSitesToLocal(allZydusSites);
      cachedAllSites = synced;
      cachedAllSitesExpiry = now + 5 * 60 * 1000;
      return response.success(res, 'Sites fetched successfully from ZydusApp API', synced);
    }

    const dbSites = await getZydusAppSites().catch(() => []);
    const synced = syncZydusSitesToLocal(dbSites);
    cachedAllSites = synced;
    cachedAllSitesExpiry = now + 5 * 60 * 1000;
    return response.success(res, 'Sites fetched successfully from ZydusApp DB', synced);
  } catch (error) {
    console.error('[getAllSites] Error:', error);
    return response.success(res, 'Sites fetched successfully (fallback)', []);
  }
};

export const createSite = async (req, res) => {
  return response.badRequest(res, 'Sites are managed centrally in ZydusApp.');
};

export const updateSite = async (req, res) => {
  return response.badRequest(res, 'Sites are managed centrally in ZydusApp.');
};

export const deleteSite = async (req, res) => {
  return response.badRequest(res, 'Sites are managed centrally in ZydusApp.');
};
