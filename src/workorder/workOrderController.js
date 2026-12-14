import prisma from '../config/prisma.js';
import response from '../utils/response.js';
import {
  ALLOWED_FREIGHT_TAX_RATES,
  ALLOWED_TAX_RATES,
  DEFAULT_LEGAL_CLAUSES,
  calculateFreight,
  calculateWorkOrderItem,
  formatDateDmy,
  getDisplayApprovedStatus,
  getISTDateParts,
  parseDateOnly,
  round2
} from './workOrderUtils.js';
import {
  canApproveDoc,
  canCancelApprovedDoc,
  canCancelPendingDoc,
  canCreateDoc,
  canDeleteDoc,
  canReadDoc,
  canUpdateDoc,
  getCentralSiteLookup,
  hydrateSiteOnRecords,
  isSiteAllowed,
  resolveAllowedSites,
  resolveCentralSiteForLocal
} from './siteAccess.js';
import { WO_UPLOAD_DIR, deleteStoredFile } from '../middleware/docUploadMiddleware.js';
import { toFullFileUrl } from '../utils/urlHelper.js';
import { streamWorkOrderPdf } from './workOrderPdfService.js';
import {
  WO_EXCLUDED_CREATE_SITE_ID,
  WO_NUMBER_ORG_PREFIX
} from '../config/workOrderConfig.js';
import { fetchZydusUsersByIds } from '../services/zydusAppService.js';

const hydrateWorkOrdersUsers = async (rows) => {
  const list = Array.isArray(rows) ? rows : [rows].filter(Boolean);
  if (list.length === 0) return rows;
  const ids = list.flatMap((w) => [w.createdById, w.updatedById, w.approvedById, w.cancelById]).filter(Boolean);
  const [userMap] = await Promise.all([
    fetchZydusUsersByIds(ids),
    hydrateSiteOnRecords(list)
  ]);
  for (const w of list) {
    if (w.createdById) w.createdBy = userMap.get(String(w.createdById));
    if (w.updatedById) w.updatedBy = userMap.get(String(w.updatedById));
    if (w.approvedById) w.approvedBy = userMap.get(String(w.approvedById));
    if (w.cancelById) w.cancelBy = userMap.get(String(w.cancelById));
  }
  return rows;
};

const parsePayload = (req) => {
  if (req.body && typeof req.body.payload === 'string') {
    return JSON.parse(req.body.payload);
  }
  return req.body || {};
};

const cleanupUploadedFiles = (files = []) => {
  for (const f of files) {
    deleteStoredFile(WO_UPLOAD_DIR, f.filename);
  }
};

const serializeWorkOrder = (wo, req) => {
  if (!wo) return null;
  return {
    id: wo.id,
    srNo: wo.srNo,
    siteId: wo.siteId,
    workOrderNo: wo.workOrderNo,
    workOrderDate: wo.workOrderDate ? wo.workOrderDate.toISOString().split('T')[0] : null,
    workOrderDateFormatted: formatDateDmy(wo.workOrderDate),
    isCapex: wo.isCapex,
    sub: wo.sub,
    reference: wo.reference,
    refDate: wo.refDate ? wo.refDate.toISOString().split('T')[0] : null,
    storeId: wo.storeId,
    vendorCode: wo.vendorCode,
    vendorName: wo.vendorName,
    vendorAddress: wo.vendorAddress,
    vendorContact: wo.vendorContact,
    vendorPhone: wo.vendorPhone,
    city: wo.city,
    state: wo.state,
    contactPerson: wo.contactPerson,
    createdById: wo.createdById,
    updatedById: wo.updatedById,
    approvedById: wo.approvedById,
    approvedDate: wo.approvedDate,
    cancelById: wo.cancelById,
    cancelDate: wo.cancelDate,
    workOrderAmt: Number(wo.workOrderAmt || 0),
    status: wo.status,
    approvedStatus: wo.approvedStatus,
    displayApprovedStatus: getDisplayApprovedStatus(wo),
    penalty: wo.penalty,
    indemnity: wo.indemnity,
    termination: wo.termination,
    governing: wo.governing,
    safetyClause: wo.safetyClause,
    created: wo.created,
    modified: wo.modified,
    site: wo.site || undefined,
    store: wo.store || undefined,
    createdBy: wo.createdBy || undefined,
    updatedBy: wo.updatedBy || undefined,
    approvedBy: wo.approvedBy || undefined,
    cancelBy: wo.cancelBy || undefined,
    items: Array.isArray(wo.items)
      ? wo.items.map((it) => ({
          id: it.id,
          workOrderDataId: it.workOrderDataId,
          description: it.description,
          qty: Number(it.qty),
          um: it.um,
          rate: Number(it.rate),
          discount: Number(it.discount),
          percentRupee: it.percentRupee,
          discountType: it.percentRupee,
          discountAmt: Number(it.discountAmt),
          tax: Number(it.tax),
          taxAmt: Number(it.taxAmt),
          netAmt: Number(it.netAmt),
          shortClose: it.shortClose,
          preClose: it.preClose,
          receivedQty: Number(it.receivedQty)
        }))
      : undefined,
    freight: wo.freight
      ? {
          id: wo.freight.id,
          workOrderDataId: wo.freight.workOrderDataId,
          freightAmt: Number(wo.freight.freightAmt),
          freightTax: wo.freight.freightTax,
          freightTaxAmt: Number(wo.freight.freightTaxAmt),
          netFreightAmt: Number(wo.freight.netFreightAmt),
          freightDescription: wo.freight.freightDescription
        }
      : undefined,
    terms: wo.terms || undefined,
    attachments: Array.isArray(wo.attachments)
      ? wo.attachments.map((att) => ({
          id: att.id,
          workOrderDataId: att.workOrderDataId,
          files: att.files,
          siteId: att.siteId,
          uploadedAt: att.uploadedAt,
          fileUrl: toFullFileUrl(`uploads/workorders/${att.files}`, req)
        }))
      : undefined
  };
};

const validateWorkOrderPayload = (data, { isEdit = false } = {}) => {
  const errors = [];

  if (!data.sub || !String(data.sub).trim()) {
    errors.push({ field: 'sub', message: 'Subject (sub) is required' });
  }

  if (!isEdit) {
    if (!data.siteId) {
      errors.push({ field: 'siteId', message: 'Site is required' });
    } else if (Number(data.siteId) === WO_EXCLUDED_CREATE_SITE_ID) {
      errors.push({ field: 'siteId', message: `Columbia Asia (site_id = ${WO_EXCLUDED_CREATE_SITE_ID}) is excluded from Work Order creation` });
    }
    if (!data.storeId) {
      errors.push({ field: 'storeId', message: 'Store is required' });
    }
  }

  if (!data.vendorCode || !String(data.vendorCode).trim()) {
    errors.push({ field: 'vendorCode', message: 'Vendor code is required' });
  }
  if (!data.vendorName || !String(data.vendorName).trim()) {
    errors.push({ field: 'vendorName', message: 'Vendor name is required' });
  }
  if (!data.vendorAddress || !String(data.vendorAddress).trim()) {
    errors.push({ field: 'vendorAddress', message: 'Vendor address is required' });
  }

  if (!Array.isArray(data.items) || data.items.length === 0) {
    errors.push({ field: 'items', message: 'At least one line item is required' });
  } else {
    data.items.forEach((it, idx) => {
      if (!it.description || !String(it.description).trim()) {
        errors.push({ field: `items[${idx}].description`, message: 'Item description is required' });
      }
      const qty = Number(it.qty);
      if (!Number.isFinite(qty) || qty <= 0) {
        errors.push({ field: `items[${idx}].qty`, message: 'Quantity must be greater than 0' });
      }
      const rate = Number(it.rate);
      if (!Number.isFinite(rate) || rate <= 0) {
        errors.push({ field: `items[${idx}].rate`, message: 'Rate must be greater than 0' });
      }
      const discount = Number(it.discount ?? 0);
      if (!Number.isFinite(discount) || discount < 0) {
        errors.push({ field: `items[${idx}].discount`, message: 'Discount cannot be negative' });
      }
      const discType = String(it.discountType ?? it.percentRupee ?? '').trim();
      if (discount > 0 && !['%', 'rupee'].includes(discType)) {
        errors.push({ field: `items[${idx}].discountType`, message: 'Discount type (% or rupee) is required when discount > 0' });
      }
      if (discType && !['%', 'rupee'].includes(discType)) {
        errors.push({ field: `items[${idx}].discountType`, message: 'Discount type must be "%" or "rupee"' });
      }
      const tax = Number(it.tax ?? 0);
      if (!ALLOWED_TAX_RATES.has(tax)) {
        errors.push({ field: `items[${idx}].tax`, message: 'Tax rate must be 0, 5, 12, 18, or 28' });
      }
    });
  }

  if (data.freight) {
    const fAmt = Number(data.freight.freightAmt ?? data.freight.freight_amt ?? 0);
    if (!Number.isFinite(fAmt) || fAmt < 0) {
      errors.push({ field: 'freight.freightAmt', message: 'Freight amount cannot be negative' });
    }
    const fTax = Number(data.freight.freightTax ?? data.freight.freight_tax ?? 0);
    if (!ALLOWED_FREIGHT_TAX_RATES.has(fTax)) {
      errors.push({ field: 'freight.freightTax', message: 'Freight tax must be 0, 5, 12, or 18' });
    }
  }

  return errors;
};

const woFullInclude = {
  site: true,
  store: true,
  items: { orderBy: { id: 'asc' } },
  freight: true,
  terms: { orderBy: { id: 'asc' } },
  attachments: { orderBy: { id: 'asc' } }
};

export const listWorkOrders = async (req, res) => {
  try {
    if (!canReadDoc(req.user, 'WO')) {
      return response.forbidden(res, 'User does not have access to Work Orders');
    }

    const { allowedSiteIds, sites: allowedSites } = await resolveAllowedSites(req.user, {
      authHeader: req.headers.authorization || null
    });
    if (allowedSiteIds.length === 0) {
      return response.success(res, 'Work orders retrieved successfully', []);
    }

    const { siteId, fromDate, toDate, search, status, approvedStatus } = req.query;
    const where = {};

    const hasSpecificSite = siteId && String(siteId).toLowerCase() !== 'all';
    if (hasSpecificSite) {
      if (!isSiteAllowed(allowedSiteIds, siteId)) {
        return response.forbidden(res, 'User does not have access to this site');
      }
      where.siteId = Number(siteId);
    } else {
      where.siteId = { in: allowedSiteIds };
    }

    if (fromDate || toDate) {
      where.workOrderDate = {};
      if (fromDate) {
        const startDt = parseDateOnly(fromDate);
        if (!startDt) return response.badRequest(res, 'Invalid fromDate');
        where.workOrderDate.gte = startDt;
      }
      if (toDate) {
        const endDt = parseDateOnly(toDate);
        if (!endDt) return response.badRequest(res, 'Invalid toDate');
        where.workOrderDate.lte = endDt;
      }
    } else if (!hasSpecificSite) {
      // Initial load: last 6 months in IST
      const { year, month, day } = getISTDateParts();
      const sixMonthsAgo = new Date(Date.UTC(year, month - 1 - 6, day));
      where.workOrderDate = { gt: sixMonthsAgo };
    }

    if (status) {
      where.status = String(status);
    }
    if (approvedStatus) {
      where.approvedStatus = String(approvedStatus);
    }

    if (search && String(search).trim()) {
      const q = String(search).trim();
      const qLower = q.toLowerCase();
      const matchingSiteIds = allowedSites
        .filter(
          (s) =>
            String(s.siteName || '').toLowerCase().includes(qLower) ||
            String(s.siteCode || '').toLowerCase().includes(qLower) ||
            String(s.siteHeader || '').toLowerCase().includes(qLower)
        )
        .map((s) => s.siteId);
      where.OR = [
        { workOrderNo: { contains: q, mode: 'insensitive' } },
        { sub: { contains: q, mode: 'insensitive' } },
        { vendorName: { contains: q, mode: 'insensitive' } },
        { vendorCode: { contains: q, mode: 'insensitive' } },
        { status: { contains: q, mode: 'insensitive' } },
        { approvedStatus: { contains: q, mode: 'insensitive' } },
        ...(matchingSiteIds.length > 0 ? [{ siteId: { in: matchingSiteIds } }] : []),
        { store: { storeName: { contains: q, mode: 'insensitive' } } }
      ];
    }

    const rows = await prisma.workOrder.findMany({
      where,
      include: {
        site: true,
        store: true
      },
      orderBy: { id: 'desc' }
    });

    await hydrateWorkOrdersUsers(rows);

    return response.success(
      res,
      'Work orders retrieved successfully',
      rows.map((r) => serializeWorkOrder(r, req))
    );
  } catch (error) {
    return response.serverError(res, 'Failed to fetch work orders', error);
  }
};

export const getNextWorkOrderNumber = async (req, res) => {
  try {
    if (!canReadDoc(req.user, 'WO')) {
      return response.forbidden(res, 'User does not have access to this action');
    }

    const siteId = Number(req.query.siteId);
    const storeId = Number(req.query.storeId);
    const isCapex = String(req.query.capex || 'false').toLowerCase() === 'true';

    if (!Number.isFinite(siteId) || !Number.isFinite(storeId)) {
      return response.badRequest(res, 'siteId and storeId are required');
    }

    const { allowedSiteIds } = await resolveAllowedSites(req.user);
    if (!isSiteAllowed(allowedSiteIds, siteId)) {
      return response.forbidden(res, 'User does not have access to this site');
    }

    const [site, store, maxAgg, lookup] = await Promise.all([
      prisma.site.findUnique({ where: { siteId } }),
      prisma.store.findUnique({ where: { id: storeId } }),
      prisma.workOrder.aggregate({
        where: { siteId },
        _max: { srNo: true }
      }),
      getCentralSiteLookup(req.headers.authorization || null)
    ]);

    if (!site) return response.notFound(res, 'Site not found');
    if (!store) return response.notFound(res, 'Store not found');

    const resolvedSite = resolveCentralSiteForLocal(site, lookup);
    const nextSrNo = (maxAgg._max.srNo || 0) + 1;
    const paddedSrNo = String(nextSrNo).padStart(3, '0');
    const { fy } = getISTDateParts();
    const workOrderNo = `${WO_NUMBER_ORG_PREFIX}/${resolvedSite.siteCode}/WO/${fy}/${store.storeCode}/${paddedSrNo}${isCapex ? 'C' : ''}`;

    return response.success(res, 'Next work order number generated', {
      srNo: nextSrNo,
      fy,
      workOrderNo
    });
  } catch (error) {
    return response.serverError(res, 'Failed to generate next work order number', error);
  }
};

export const getWorkOrderById = async (req, res) => {
  try {
    if (!canReadDoc(req.user, 'WO')) {
      return response.forbidden(res, 'User does not have access to Work Orders');
    }
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      return response.badRequest(res, 'Invalid work order ID');
    }

    const wo = await prisma.workOrder.findUnique({
      where: { id },
      include: {
        ...woFullInclude,
        grns: {
          orderBy: { grnId: 'desc' },
          select: { grnId: true, grnNo: true, invoiceNo: true, inDate: true, netGrnAmt: true, status: true, created: true }
        }
      }
    });

    if (!wo) {
      return response.notFound(res, 'Work order not found');
    }

    const { allowedSiteIds } = await resolveAllowedSites(req.user);
    if (!isSiteAllowed(allowedSiteIds, wo.siteId)) {
      return response.forbidden(res, 'User does not have access to this site');
    }

    await hydrateWorkOrdersUsers(wo);

    return response.success(res, 'Work order fetched successfully', {
      ...serializeWorkOrder(wo, req),
      grns: wo.grns.map((g) => ({
        ...g,
        inDate: g.inDate ? g.inDate.toISOString().split('T')[0] : null,
        netGrnAmt: Number(g.netGrnAmt)
      }))
    });
  } catch (error) {
    return response.serverError(res, 'Failed to fetch work order details', error);
  }
};

export const createWorkOrder = async (req, res) => {
  const uploadedFiles = req.uploadedFiles || [];
  try {
    if (!canCreateDoc(req.user, 'WO')) {
      cleanupUploadedFiles(uploadedFiles);
      return response.forbidden(res, 'User does not have permission to create Work Orders');
    }

    let data;
    try {
      data = parsePayload(req);
    } catch {
      cleanupUploadedFiles(uploadedFiles);
      return response.badRequest(res, 'Invalid JSON payload');
    }

    const validationErrors = validateWorkOrderPayload(data, { isEdit: false });
    if (validationErrors.length > 0) {
      cleanupUploadedFiles(uploadedFiles);
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: validationErrors
      });
    }

    const siteId = Number(data.siteId);
    const storeId = Number(data.storeId);
    const { allowedSiteIds } = await resolveAllowedSites(req.user);
    if (!isSiteAllowed(allowedSiteIds, siteId)) {
      cleanupUploadedFiles(uploadedFiles);
      return response.forbidden(res, 'User does not have access to this site');
    }

    const computedItems = data.items.map(calculateWorkOrderItem);
    const computedFreight = calculateFreight(data.freight || {});
    const itemsSum = computedItems.reduce((acc, it) => round2(acc + it.netAmt), 0);
    const workOrderAmt = round2(itemsSum + computedFreight.netFreightAmt);

    const { isoDate, fy } = getISTDateParts();
    const woDate = parseDateOnly(data.workOrderDate || isoDate);
    if (!woDate) {
      cleanupUploadedFiles(uploadedFiles);
      return response.badRequest(res, 'Invalid workOrderDate');
    }
    const refDate = data.refDate ? parseDateOnly(data.refDate) : null;
    const isCapex = Boolean(data.capex ?? data.isCapex);

    const clauses = data.clauses || {};
    const penalty = clauses.penalty ?? data.penalty ?? DEFAULT_LEGAL_CLAUSES.penalty;
    const indemnity = clauses.indemnity ?? data.indemnity ?? DEFAULT_LEGAL_CLAUSES.indemnity;
    const termination = clauses.termination ?? data.termination ?? DEFAULT_LEGAL_CLAUSES.termination;
    const governing = clauses.governing ?? data.governing ?? DEFAULT_LEGAL_CLAUSES.governing;
    const safetyClause = clauses.safetyClause ?? data.safetyClause ?? DEFAULT_LEGAL_CLAUSES.safetyClause;

    const customTerms = Array.isArray(data.customTerms)
      ? data.customTerms
          .map((t) => ({
            code: String(t.code || '').trim(),
            termCondition: String(t.termCondition || '').trim()
          }))
          .filter((t) => t.code && t.termCondition)
      : [];

    const centralLookup = await getCentralSiteLookup(req.headers.authorization || null);

    const createdWo = await prisma.$transaction(async (tx) => {
      // Lock parent site row for atomic sr_no generation
      const lockedSites = await tx.$queryRaw`
        SELECT site_id, mst_id FROM site WHERE site_id = ${siteId} FOR UPDATE
      `;
      if (!lockedSites || lockedSites.length === 0) {
        const err = new Error('Site not found');
        err.statusCode = 404;
        throw err;
      }
      const resolvedSite = resolveCentralSiteForLocal(
        { siteId: lockedSites[0].site_id, mstId: lockedSites[0].mst_id },
        centralLookup
      );
      const siteCode = resolvedSite.siteCode;

      const store = await tx.store.findUnique({ where: { id: storeId } });
      if (!store) {
        const err = new Error('Store not found');
        err.statusCode = 404;
        throw err;
      }

      const maxRes = await tx.$queryRaw`
        SELECT COALESCE(MAX(sr_no), 0) + 1 AS next_sr_no
        FROM work_order_data
        WHERE site_id = ${siteId}
      `;
      const srNo = Number(maxRes[0].next_sr_no);
      const paddedSrNo = String(srNo).padStart(3, '0');
      const workOrderNo = `${WO_NUMBER_ORG_PREFIX}/${siteCode}/WO/${fy}/${store.storeCode}/${paddedSrNo}${isCapex ? 'C' : ''}`;

      const wo = await tx.workOrder.create({
        data: {
          srNo,
          siteId,
          workOrderNo,
          workOrderDate: woDate,
          isCapex,
          sub: String(data.sub).trim(),
          reference: data.reference ? String(data.reference).trim() : null,
          refDate,
          storeId,
          vendorCode: String(data.vendorCode).trim(),
          vendorName: String(data.vendorName).trim(),
          vendorAddress: String(data.vendorAddress).trim(),
          vendorContact: String(data.vendorContact || '').trim(),
          vendorPhone: String(data.vendorPhone || '').trim(),
          city: data.city ? String(data.city).trim() : null,
          state: data.state ? String(data.state).trim() : null,
          contactPerson: data.contactPerson ? String(data.contactPerson).trim() : null,
          createdById: req.user.id,
          workOrderAmt,
          status: 'Pending',
          approvedStatus: 'Pending',
          penalty,
          indemnity,
          termination,
          governing,
          safetyClause,
          items: {
            create: computedItems
          },
          freight: {
            create: computedFreight
          },
          ...(customTerms.length > 0 ? { terms: { create: customTerms } } : {}),
          ...(uploadedFiles.length > 0
            ? {
                attachments: {
                  create: uploadedFiles.map((f) => ({
                    files: f.filename,
                    siteId
                  }))
                }
              }
            : {})
        },
        include: woFullInclude
      });

      return wo;
    });

    await hydrateWorkOrdersUsers(createdWo);

    return response.created(res, 'Work order created successfully', serializeWorkOrder(createdWo, req));
  } catch (error) {
    cleanupUploadedFiles(uploadedFiles);
    if (error.statusCode === 404) {
      return response.notFound(res, error.message);
    }
    return response.serverError(res, 'Failed to create work order', error);
  }
};

export const updateWorkOrder = async (req, res) => {
  const uploadedFiles = req.uploadedFiles || [];
  try {
    if (!canUpdateDoc(req.user, 'WO')) {
      cleanupUploadedFiles(uploadedFiles);
      return response.forbidden(res, 'User does not have permission to edit Work Orders');
    }

    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      cleanupUploadedFiles(uploadedFiles);
      return response.badRequest(res, 'Invalid work order ID');
    }

    let data;
    try {
      data = parsePayload(req);
    } catch {
      cleanupUploadedFiles(uploadedFiles);
      return response.badRequest(res, 'Invalid JSON payload');
    }

    const existing = await prisma.workOrder.findUnique({
      where: { id },
      include: { items: true, terms: true, attachments: true }
    });
    if (!existing) {
      cleanupUploadedFiles(uploadedFiles);
      return response.notFound(res, 'Work order not found');
    }

    const { allowedSiteIds } = await resolveAllowedSites(req.user);
    if (!isSiteAllowed(allowedSiteIds, existing.siteId)) {
      cleanupUploadedFiles(uploadedFiles);
      return response.forbidden(res, 'User does not have access to this site');
    }

    if (existing.status !== 'Pending' || existing.approvedStatus !== 'Pending') {
      cleanupUploadedFiles(uploadedFiles);
      return res.status(409).json({
        success: false,
        message: 'Only Pending work orders can be edited'
      });
    }

    const validationErrors = validateWorkOrderPayload(data, { isEdit: true });
    if (validationErrors.length > 0) {
      cleanupUploadedFiles(uploadedFiles);
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: validationErrors
      });
    }

    const computedFreight = calculateFreight(data.freight || {});
    const itemEntries = data.items.map((raw) => ({
      id: raw.id ? Number(raw.id) : null,
      computed: calculateWorkOrderItem(raw)
    }));
    const itemsSum = itemEntries.reduce((acc, e) => round2(acc + e.computed.netAmt), 0);
    const workOrderAmt = round2(itemsSum + computedFreight.netFreightAmt);

    const refDate = data.refDate !== undefined ? parseDateOnly(data.refDate) : existing.refDate;
    const clauses = data.clauses || {};

    const deletedItemIds = Array.isArray(data.deletedItemIds)
      ? data.deletedItemIds.map(Number).filter(Number.isFinite)
      : [];
    const deletedTermIds = Array.isArray(data.deletedTermIds)
      ? data.deletedTermIds.map(Number).filter(Number.isFinite)
      : [];
    const deletedAttachmentIds = Array.isArray(data.deletedAttachmentIds)
      ? data.deletedAttachmentIds.map(Number).filter(Number.isFinite)
      : [];

    const existingItemIds = new Set(existing.items.map((it) => it.id));
    const existingTermIds = new Set(existing.terms.map((t) => t.id));
    const filesToDeleteFromDisk = existing.attachments
      .filter((att) => deletedAttachmentIds.includes(att.id))
      .map((att) => att.files);

    const updatedWo = await prisma.$transaction(async (tx) => {
      if (deletedItemIds.length > 0) {
        await tx.workOrderItem.deleteMany({
          where: { id: { in: deletedItemIds }, workOrderDataId: id }
        });
      }

      for (const entry of itemEntries) {
        if (entry.id && existingItemIds.has(entry.id) && !deletedItemIds.includes(entry.id)) {
          await tx.workOrderItem.update({
            where: { id: entry.id },
            data: entry.computed
          });
        } else {
          await tx.workOrderItem.create({
            data: {
              workOrderDataId: id,
              ...entry.computed
            }
          });
        }
      }

      await tx.freightCharge.upsert({
        where: { workOrderDataId: id },
        update: computedFreight,
        create: { workOrderDataId: id, ...computedFreight }
      });

      if (deletedTermIds.length > 0) {
        await tx.termCondition.deleteMany({
          where: { id: { in: deletedTermIds }, workOrderDataId: id }
        });
      }

      if (Array.isArray(data.customTerms)) {
        for (const t of data.customTerms) {
          const code = String(t.code || '').trim();
          const termCondition = String(t.termCondition || '').trim();
          if (!code || !termCondition) continue;
          const tid = t.id ? Number(t.id) : null;
          if (tid && existingTermIds.has(tid) && !deletedTermIds.includes(tid)) {
            await tx.termCondition.update({
              where: { id: tid },
              data: { code, termCondition }
            });
          } else {
            await tx.termCondition.create({
              data: { workOrderDataId: id, code, termCondition }
            });
          }
        }
      }

      if (deletedAttachmentIds.length > 0) {
        await tx.workOrderAttachment.deleteMany({
          where: { id: { in: deletedAttachmentIds }, workOrderDataId: id }
        });
      }

      if (uploadedFiles.length > 0) {
        await tx.workOrderAttachment.createMany({
          data: uploadedFiles.map((f) => ({
            workOrderDataId: id,
            files: f.filename,
            siteId: existing.siteId
          }))
        });
      }

      return tx.workOrder.update({
        where: { id },
        data: {
          sub: String(data.sub).trim(),
          reference: data.reference !== undefined ? (data.reference ? String(data.reference).trim() : null) : existing.reference,
          refDate,
          vendorCode: String(data.vendorCode).trim(),
          vendorName: String(data.vendorName).trim(),
          vendorAddress: String(data.vendorAddress).trim(),
          vendorContact: data.vendorContact !== undefined ? String(data.vendorContact || '').trim() : existing.vendorContact,
          vendorPhone: data.vendorPhone !== undefined ? String(data.vendorPhone || '').trim() : existing.vendorPhone,
          city: data.city !== undefined ? (data.city ? String(data.city).trim() : null) : existing.city,
          state: data.state !== undefined ? (data.state ? String(data.state).trim() : null) : existing.state,
          contactPerson: data.contactPerson !== undefined ? (data.contactPerson ? String(data.contactPerson).trim() : null) : existing.contactPerson,
          updatedById: req.user.id,
          workOrderAmt,
          penalty: clauses.penalty ?? data.penalty ?? existing.penalty,
          indemnity: clauses.indemnity ?? data.indemnity ?? existing.indemnity,
          termination: clauses.termination ?? data.termination ?? existing.termination,
          governing: clauses.governing ?? data.governing ?? existing.governing,
          safetyClause: clauses.safetyClause ?? data.safetyClause ?? existing.safetyClause
        },
        include: woFullInclude
      });
    });

    for (const fname of filesToDeleteFromDisk) {
      deleteStoredFile(WO_UPLOAD_DIR, fname);
    }

    await hydrateWorkOrdersUsers(updatedWo);

    return response.success(res, 'Work order updated successfully', serializeWorkOrder(updatedWo, req));
  } catch (error) {
    cleanupUploadedFiles(uploadedFiles);
    return response.serverError(res, 'Failed to update work order', error);
  }
};

export const updateWorkOrderVendorContact = async (req, res) => {
  try {
    if (!canUpdateDoc(req.user, 'WO')) {
      return response.forbidden(res, 'User does not have UPDATE permission for this action');
    }
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      return response.badRequest(res, 'Invalid work order ID');
    }

    const existing = await prisma.workOrder.findUnique({ where: { id } });
    if (!existing) {
      return response.notFound(res, 'Work order not found');
    }

    const { allowedSiteIds } = await resolveAllowedSites(req.user);
    if (!isSiteAllowed(allowedSiteIds, existing.siteId)) {
      return response.forbidden(res, 'User does not have access to this site');
    }

    if (existing.status !== 'Pending' || existing.approvedStatus !== 'Pending') {
      return res.status(409).json({
        success: false,
        message: 'Only Pending work orders can be edited'
      });
    }

    const { vendorAddress, city, state, vendorContact, vendorPhone } = req.body || {};
    const updated = await prisma.workOrder.update({
      where: { id },
      data: {
        vendorAddress: vendorAddress !== undefined ? String(vendorAddress).trim() : existing.vendorAddress,
        city: city !== undefined ? (city ? String(city).trim() : null) : existing.city,
        state: state !== undefined ? (state ? String(state).trim() : null) : existing.state,
        vendorContact: vendorContact !== undefined ? String(vendorContact || '').trim() : existing.vendorContact,
        vendorPhone: vendorPhone !== undefined ? String(vendorPhone || '').trim() : existing.vendorPhone,
        updatedById: req.user.id
      },
      include: woFullInclude
    });

    await hydrateWorkOrdersUsers(updated);

    return response.success(res, 'Vendor contact details updated successfully', serializeWorkOrder(updated, req));
  } catch (error) {
    return response.serverError(res, 'Failed to update vendor contact details', error);
  }
};

export const approveWorkOrder = async (req, res) => {
  try {
    if (!canApproveDoc(req.user)) {
      return response.forbidden(res, 'User does not have WO_APPROVE permission to approve Work Orders');
    }
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      return response.badRequest(res, 'Invalid work order ID');
    }

    const existing = await prisma.workOrder.findUnique({ where: { id } });
    if (!existing) {
      return response.notFound(res, 'Work order not found');
    }

    const { allowedSiteIds } = await resolveAllowedSites(req.user);
    if (!isSiteAllowed(allowedSiteIds, existing.siteId)) {
      return response.forbidden(res, 'User does not have access to this site');
    }

    if (existing.status !== 'Pending' || existing.approvedStatus !== 'Pending') {
      return res.status(409).json({
        success: false,
        message: 'Only Pending work orders can be approved'
      });
    }

    const updated = await prisma.workOrder.update({
      where: { id },
      data: {
        approvedStatus: 'Approved',
        approvedById: req.user.id,
        approvedDate: new Date()
      },
      include: woFullInclude
    });

    await hydrateWorkOrdersUsers(updated);

    return response.success(res, 'Work order approved successfully', serializeWorkOrder(updated, req));
  } catch (error) {
    return response.serverError(res, 'Failed to approve work order', error);
  }
};

export const cancelWorkOrder = async (req, res) => {
  try {
    if (!canReadDoc(req.user, 'WO')) {
      return response.forbidden(res, 'User does not have access to cancel Work Orders');
    }
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      return response.badRequest(res, 'Invalid work order ID');
    }

    const existing = await prisma.workOrder.findUnique({ where: { id } });
    if (!existing) {
      return response.notFound(res, 'Work order not found');
    }

    const { allowedSiteIds } = await resolveAllowedSites(req.user);
    if (!isSiteAllowed(allowedSiteIds, existing.siteId)) {
      return response.forbidden(res, 'User does not have access to this site');
    }

    if (existing.status === 'Cancel' || existing.status === 'Closed') {
      return res.status(409).json({
        success: false,
        message: 'Closed or already cancelled work orders cannot be cancelled'
      });
    }

    if (existing.approvedStatus === 'Approved') {
      if (!canCancelApprovedDoc(req.user)) {
        return response.forbidden(res, 'User does not have WO_CANCEL_APPROVED permission to cancel an Approved work order');
      }
    } else if (!canCancelPendingDoc(req.user, 'WO')) {
      return response.forbidden(res, 'User does not have permission to cancel Pending work orders');
    }

    const updated = await prisma.workOrder.update({
      where: { id },
      data: {
        status: 'Cancel',
        approvedStatus: 'Cancel',
        cancelById: req.user.id,
        cancelDate: new Date()
      },
      include: woFullInclude
    });

    await hydrateWorkOrdersUsers(updated);

    return response.success(res, 'Work order cancelled successfully', serializeWorkOrder(updated, req));
  } catch (error) {
    return response.serverError(res, 'Failed to cancel work order', error);
  }
};

const csvEscape = (value) => {
  const str = String(value ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
};

export const exportWorkOrderCsv = async (req, res) => {
  try {
    if (!canReadDoc(req.user, 'WO')) {
      return response.forbidden(res, 'User does not have access to export Work Orders');
    }
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      return response.badRequest(res, 'Invalid work order ID');
    }

    const wo = await prisma.workOrder.findUnique({
      where: { id },
      include: { items: { orderBy: { id: 'asc' } } }
    });
    if (!wo) {
      return response.notFound(res, 'Work order not found');
    }

    const { allowedSiteIds } = await resolveAllowedSites(req.user);
    if (!isSiteAllowed(allowedSiteIds, wo.siteId)) {
      return response.forbidden(res, 'User does not have access to this site');
    }

    const header = [
      'Order_No',
      'Description',
      'quantity',
      'Rate',
      'Discount',
      'Discount_Amt',
      'Tax',
      'Tax_Amt',
      'Net_Amt',
      'Received_Qty'
    ].join(',');

    const lines = wo.items.map((it) =>
      [
        csvEscape(wo.workOrderNo),
        csvEscape(it.description),
        csvEscape(`${Number(it.qty)} ${it.um || ''}`.trim()),
        csvEscape(Number(it.rate)),
        csvEscape(`${Number(it.discount)} ${it.percentRupee || ''}`.trim()),
        csvEscape(Number(it.discountAmt)),
        csvEscape(Number(it.tax)),
        csvEscape(Number(it.taxAmt)),
        csvEscape(Number(it.netAmt)),
        csvEscape(Number(it.receivedQty))
      ].join(',')
    );

    const csvContent = [header, ...lines].join('\r\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="Item-Detail.csv"');
    return res.status(200).send(csvContent);
  } catch (error) {
    return response.serverError(res, 'Failed to export work order CSV', error);
  }
};

export const generateWorkOrderPdf = async (req, res) => {
  try {
    if (!canReadDoc(req.user, 'WO')) {
      return response.forbidden(res, 'User does not have access to print Work Orders');
    }
    const id = Number(req.params.id);
    if (!Number.isFinite(id)) {
      return response.badRequest(res, 'Invalid work order ID');
    }

    const wo = await prisma.workOrder.findUnique({
      where: { id },
      include: woFullInclude
    });
    if (!wo) {
      return response.notFound(res, 'Work order not found');
    }

    const { allowedSiteIds } = await resolveAllowedSites(req.user);
    if (!isSiteAllowed(allowedSiteIds, wo.siteId)) {
      return response.forbidden(res, 'User does not have access to this site');
    }

    await hydrateWorkOrdersUsers(wo);

    return streamWorkOrderPdf(wo, req.user, res);
  } catch (error) {
    if (!res.headersSent) {
      return response.serverError(res, 'Failed to generate Work Order PDF', error);
    }
  }
};

export const listWorkOrderDocs = async (req, res) => {
  try {
    if (!canReadDoc(req.user, 'WO')) {
      return response.forbidden(res, 'User does not have access to Work Order Documents');
    }

    const { allowedSiteIds } = await resolveAllowedSites(req.user);
    if (allowedSiteIds.length === 0) {
      return response.success(res, 'Work order documents retrieved successfully', []);
    }

    const { siteId } = req.query;
    let filterSiteIds = allowedSiteIds;
    if (siteId && String(siteId).toLowerCase() !== 'all') {
      if (!isSiteAllowed(allowedSiteIds, siteId)) {
        return response.forbidden(res, 'User does not have access to this site');
      }
      filterSiteIds = [Number(siteId)];
    }

    const docs = await prisma.workOrderAttachment.findMany({
      where: { siteId: { in: filterSiteIds } },
      include: {
        site: true,
        workOrder: {
          select: { id: true, workOrderNo: true, workOrderDate: true, vendorName: true }
        }
      },
      orderBy: { id: 'desc' }
    });

    await hydrateSiteOnRecords(docs, req.headers.authorization || null);

    const formatted = docs.map((d) => ({
      id: d.id,
      workOrderDataId: d.workOrderDataId,
      workOrderNo: d.workOrder?.workOrderNo || '',
      siteId: d.siteId,
      siteName: d.site?.siteName || '',
      files: d.files,
      uploadedAt: d.uploadedAt,
      fileUrl: toFullFileUrl(`uploads/workorders/${d.files}`, req)
    }));

    return response.success(res, 'Work order documents retrieved successfully', formatted);
  } catch (error) {
    return response.serverError(res, 'Failed to fetch work order documents', error);
  }
};

export const deleteWorkOrderDoc = async (req, res) => {
  try {
    if (!canDeleteDoc(req.user, 'WO')) {
      return response.forbidden(res, 'User does not have DELETE permission to delete Work Order Documents');
    }
    const attachmentId = Number(req.params.attachmentId);
    if (!Number.isFinite(attachmentId)) {
      return response.badRequest(res, 'Invalid attachment ID');
    }

    const att = await prisma.workOrderAttachment.findUnique({
      where: { id: attachmentId },
      include: { workOrder: { select: { siteId: true } } }
    });
    if (!att) {
      return response.notFound(res, 'Attachment not found');
    }

    const { allowedSiteIds } = await resolveAllowedSites(req.user);
    const effectiveSiteId = att.workOrder?.siteId || att.siteId;
    if (!isSiteAllowed(allowedSiteIds, effectiveSiteId)) {
      return response.forbidden(res, 'User does not have access to this site');
    }

    await prisma.workOrderAttachment.delete({ where: { id: attachmentId } });
    deleteStoredFile(WO_UPLOAD_DIR, att.files);

    return response.success(res, 'Work order attachment deleted successfully');
  } catch (error) {
    return response.serverError(res, 'Failed to delete work order attachment', error);
  }
};
