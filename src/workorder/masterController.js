import prisma from '../config/prisma.js';
import response from '../utils/response.js';
import {
  getOracleVendorByCode,
  getOracleVendorsList,
  getOraclePoDetails,
  getOraclePoDocNumbersByDate
} from '../services/oracleQueryService.js';
import { resolveAllowedSites, canReadDoc } from './siteAccess.js';
import { DEFAULT_LEGAL_CLAUSES, parseDateOnly } from './workOrderUtils.js';
import { streamHinaiPoPdf } from './hinaiPoPdfService.js';
import { WO_HINAI_DEFAULT_ORGSTRUCT_CODE } from '../config/workOrderConfig.js';

export const getMasterSites = async (req, res) => {
  try {
    const { excludeSiteId } = req.query;
    const authHeader = req.headers['authorization'] || null;
    const { sites } = await resolveAllowedSites(req.user, {
      excludeSiteId: excludeSiteId !== undefined ? excludeSiteId : null,
      authHeader
    });
    return response.success(res, 'Sites retrieved successfully', sites);
  } catch (error) {
    return response.serverError(res, 'Failed to fetch sites', error);
  }
};

export const getMasterStores = async (req, res) => {
  try {
    const stores = await prisma.store.findMany({
      where: { status: 'Active' },
      orderBy: [{ sequence: 'asc' }, { storeName: 'asc' }]
    });
    return response.success(res, 'Stores retrieved successfully', stores);
  } catch (error) {
    return response.serverError(res, 'Failed to fetch stores', error);
  }
};

export const getMasterVendors = async (req, res) => {
  try {
    const { search = '', limit = null } = req.query;
    const vendors = await getOracleVendorsList({
      search: String(search || '').trim(),
      limit: limit ? parseInt(limit, 10) : null
    });
    return response.success(res, 'Vendors retrieved successfully', vendors);
  } catch (error) {
    return response.serverError(res, 'Failed to fetch vendors from Oracle HINAI', error);
  }
};

export const getMasterVendorByCode = async (req, res) => {
  try {
    const { vendorCode } = req.params;
    const vendor = await getOracleVendorByCode(vendorCode);
    if (!vendor) {
      return response.notFound(res, `Vendor "${vendorCode}" not found`);
    }
    return response.success(res, 'Vendor details retrieved successfully', vendor);
  } catch (error) {
    return response.serverError(res, 'Failed to fetch vendor details', error);
  }
};

export const getTermCodes = async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    const rows = await prisma.termCondition.findMany({
      where: q ? { code: { contains: q, mode: 'insensitive' } } : undefined,
      distinct: ['code'],
      select: { code: true, termCondition: true },
      orderBy: { code: 'asc' },
      take: 30
    });
    return response.success(res, 'Term codes retrieved successfully', rows);
  } catch (error) {
    return response.serverError(res, 'Failed to fetch term codes', error);
  }
};

export const getDefaultClauses = async (req, res) => {
  return response.success(res, 'Default legal clauses retrieved successfully', DEFAULT_LEGAL_CLAUSES);
};

export const getHinaiPosByDate = async (req, res) => {
  try {
    if (!canReadDoc(req.user, 'WO')) {
      return response.forbidden(res, 'User does not have access to this action');
    }
    const { date, orgstructcode = WO_HINAI_DEFAULT_ORGSTRUCT_CODE } = req.query;
    if (!date) {
      return response.badRequest(res, 'Query parameter "date" is required');
    }
    const parsed = parseDateOnly(date);
    if (!parsed) {
      return response.badRequest(res, 'Invalid date format');
    }
    const dd = String(parsed.getUTCDate()).padStart(2, '0');
    const mm = String(parsed.getUTCMonth() + 1).padStart(2, '0');
    const yyyy = parsed.getUTCFullYear();
    const docNumbers = await getOraclePoDocNumbersByDate(`${dd}-${mm}-${yyyy}`, orgstructcode);
    return response.success(res, 'HINAI POs retrieved successfully', docNumbers);
  } catch (error) {
    return response.serverError(res, 'Failed to fetch HINAI POs', error);
  }
};

const resolveHinaiPoParams = (req) => {
  const docNumber = String(req.params?.docNumber || req.query?.docno || req.query?.docNumber || '').trim();
  const orgstructid = req.query?.orgstructid || req.query?.orgstructcode || null;
  return { docNumber, orgstructid };
};

export const getHinaiPoDetail = async (req, res) => {
  try {
    if (!canReadDoc(req.user, 'WO')) {
      return response.forbidden(res, 'User does not have access to this action');
    }
    const { docNumber, orgstructid } = resolveHinaiPoParams(req);
    if (!docNumber) {
      return response.badRequest(res, 'PO docNumber (or query param "docno") is required');
    }

    const po = await getOraclePoDetails(docNumber, orgstructid);
    if (!po) {
      return response.notFound(res, `HINAI PO "${docNumber}" not found`);
    }

    return response.success(res, 'HINAI PO details retrieved successfully', po);
  } catch (error) {
    return response.serverError(res, 'Failed to fetch HINAI PO details', error);
  }
};

export const generateHinaiPoPdf = async (req, res) => {
  try {
    if (!canReadDoc(req.user, 'WO')) {
      return response.forbidden(res, 'User does not have access to this action');
    }
    const { docNumber, orgstructid } = resolveHinaiPoParams(req);
    if (!docNumber) {
      return response.badRequest(res, 'PO docNumber (or query param "docno") is required');
    }

    const po = await getOraclePoDetails(docNumber, orgstructid);
    if (!po) {
      return response.notFound(res, `HINAI PO "${docNumber}" not found`);
    }

    return streamHinaiPoPdf(po, req.user, res);
  } catch (error) {
    if (!res.headersSent) {
      return response.serverError(res, 'Failed to generate HINAI PO PDF', error);
    }
  }
};
