import prisma from '../config/prisma.js';
import response from '../utils/response.js';
import {
  ALLOWED_FREIGHT_TAX_RATES,
  calculateFreight,
  calculateGrnItemAmount,
  computeWorkOrderStatusFromItems,
  formatDateDmy,
  getISTDateParts,
  parseDateOnly,
  round2,
  toISTDayBounds
} from '../workorder/workOrderUtils.js';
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
} from '../workorder/siteAccess.js';
import { GRN_UPLOAD_DIR, deleteStoredFile } from '../middleware/docUploadMiddleware.js';
import { toFullFileUrl } from '../utils/urlHelper.js';
import { streamGrnPdf } from './grnPdfService.js';
import {
  GRN_ADVISORY_LOCK_KEY,
  GRN_NUMBER_ORG_PREFIX
} from '../config/grnConfig.js';
import { fetchZydusUsersByIds } from '../services/zydusAppService.js';

const hydrateGrnsUsers = async (rows) => {
  const list = Array.isArray(rows) ? rows : [rows].filter(Boolean);
  if (list.length === 0) return rows;
  const ids = list.flatMap((g) => [g.createdById, g.updatedById, g.approvedById, g.cancelById]).filter(Boolean);
  const [userMap] = await Promise.all([
    fetchZydusUsersByIds(ids),
    hydrateSiteOnRecords(list)
  ]);
  for (const g of list) {
    if (g.createdById) g.createdBy = userMap.get(String(g.createdById));
    if (g.updatedById) g.updatedBy = userMap.get(String(g.updatedById));
    if (g.approvedById) g.approvedBy = userMap.get(String(g.approvedById));
    if (g.cancelById) g.cancelBy = userMap.get(String(g.cancelById));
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
    deleteStoredFile(GRN_UPLOAD_DIR, f.filename);
  }
};

const serializeGrn = (grn, req) => {
  if (!grn) return null;
  return {
    grnId: grn.grnId,
    id: grn.grnId,
    grnNo: grn.grnNo,
    invoiceNo: grn.invoiceNo,
    invoiceDate: grn.inDate ? grn.inDate.toISOString().split('T')[0] : null,
    inDate: grn.inDate ? grn.inDate.toISOString().split('T')[0] : null,
    invoiceDateFormatted: formatDateDmy(grn.inDate),
    workOrderDataId: grn.workOrderDataId,
    workOrderId: grn.workOrderDataId,
    freightAmt: Number(grn.freightAmt || 0),
    freightTax: grn.freightTax,
    freightTaxAmt: Number(grn.freightTaxAmt || 0),
    netFreightAmt: Number(grn.netFreightAmt || 0),
    freightDescription: grn.freightDescription,
    netGrnAmt: Number(grn.netGrnAmt || 0),
    createdById: grn.createdById,
    updatedById: grn.updatedById,
    approvedById: grn.approvedById,
    approveDate: grn.approveDate,
    cancelById: grn.cancelById,
    cancelDate: grn.cancelDate,
    status: grn.status,
    remarks: grn.remarks,
    created: grn.created,
    createdDateFormatted: formatDateDmy(grn.created),
    updated: grn.updated,
    workOrder: grn.workOrder
      ? {
          id: grn.workOrder.id,
          workOrderNo: grn.workOrder.workOrderNo,
          workOrderDate: grn.workOrder.workOrderDate
            ? grn.workOrder.workOrderDate.toISOString().split('T')[0]
            : null,
          sub: grn.workOrder.sub,
          siteId: grn.workOrder.siteId,
          storeId: grn.workOrder.storeId,
          vendorCode: grn.workOrder.vendorCode,
          vendorName: grn.workOrder.vendorName,
          vendorAddress: grn.workOrder.vendorAddress,
          vendorContact: grn.workOrder.vendorContact,
          vendorPhone: grn.workOrder.vendorPhone,
          city: grn.workOrder.city,
          state: grn.workOrder.state,
          contactPerson: grn.workOrder.contactPerson,
          status: grn.workOrder.status,
          approvedStatus: grn.workOrder.approvedStatus,
          site: grn.workOrder.site || undefined,
          store: grn.workOrder.store || undefined,
          items: Array.isArray(grn.workOrder.items)
            ? grn.workOrder.items.map((it) => ({
                id: it.id,
                description: it.description,
                qty: Number(it.qty),
                um: it.um,
                rate: Number(it.rate),
                discountAmt: Number(it.discountAmt),
                tax: Number(it.tax),
                taxAmt: Number(it.taxAmt),
                netAmt: Number(it.netAmt),
                receivedQty: Number(it.receivedQty)
              }))
            : undefined
        }
      : undefined,
    createdBy: grn.createdBy || undefined,
    updatedBy: grn.updatedBy || undefined,
    approvedBy: grn.approvedBy || undefined,
    cancelBy: grn.cancelBy || undefined,
    items: Array.isArray(grn.items)
      ? grn.items.map((gi) => ({
          id: gi.id,
          grnId: gi.grnId,
          itemId: gi.itemId,
          receivedQty: Number(gi.receivedQty),
          um: gi.um,
          grnAmt: Number(gi.grnAmt),
          created: gi.created,
          item: gi.item
            ? {
                id: gi.item.id,
                description: gi.item.description,
                qty: Number(gi.item.qty),
                um: gi.item.um,
                rate: Number(gi.item.rate),
                discountAmt: Number(gi.item.discountAmt),
                tax: Number(gi.item.tax),
                taxAmt: Number(gi.item.taxAmt),
                netAmt: Number(gi.item.netAmt),
                receivedQty: Number(gi.item.receivedQty)
              }
            : undefined
        }))
      : undefined,
    attachments: Array.isArray(grn.attachments)
      ? grn.attachments.map((att) => ({
          id: att.id,
          grnId: att.grnId,
          file: att.file,
          siteId: att.siteId,
          uploadedAt: att.uploadedAt,
          fileUrl: toFullFileUrl(`uploads/grns/${att.file}`, req)
        }))
      : undefined
  };
};

const grnFullInclude = {
  workOrder: {
    include: {
      site: true,
      store: true,
      items: { orderBy: { id: 'asc' } },
      freight: true
    }
  },
  items: {
    include: { item: true },
    orderBy: { id: 'asc' }
  },
  attachments: { orderBy: { id: 'asc' } }
};

export const listGrns = async (req, res) => {
  try {
    if (!canReadDoc(req.user, 'GRN')) {
      return response.forbidden(res, 'User does not have access to GRNs');
    }

    const { allowedSiteIds, sites: allowedSites } = await resolveAllowedSites(req.user, {
      authHeader: req.headers.authorization || null
    });
    if (allowedSiteIds.length === 0) {
      return response.success(res, 'GRNs retrieved successfully', []);
    }

    const { siteId, fromDate, toDate, search, status } = req.query;
    const where = {};

    const hasSpecificSite = siteId && String(siteId).toLowerCase() !== 'all';
    if (hasSpecificSite) {
      if (!isSiteAllowed(allowedSiteIds, siteId)) {
        return response.forbidden(res, 'User does not have access to this site');
      }
      where.workOrder = { siteId: Number(siteId) };
    } else {
      where.workOrder = { siteId: { in: allowedSiteIds } };
    }

    if (fromDate || toDate) {
      where.created = {};
      if (fromDate) {
        const bounds = toISTDayBounds(fromDate);
        if (!bounds) return response.badRequest(res, 'Invalid fromDate');
        where.created.gte = bounds.start;
      }
      if (toDate) {
        const bounds = toISTDayBounds(toDate);
        if (!bounds) return response.badRequest(res, 'Invalid toDate');
        where.created.lte = bounds.end;
      }
    } else if (!hasSpecificSite) {
      // Initial load: current month in IST
      const { year, month } = getISTDateParts();
      const monthStr = String(month).padStart(2, '0');
      const monthStart = new Date(`${year}-${monthStr}-01T00:00:00.000+05:30`);
      where.created = { gte: monthStart };
    }

    if (status) {
      where.status = String(status);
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
        { grnNo: { contains: q, mode: 'insensitive' } },
        { invoiceNo: { contains: q, mode: 'insensitive' } },
        { status: { contains: q, mode: 'insensitive' } },
        { workOrder: { workOrderNo: { contains: q, mode: 'insensitive' } } },
        { workOrder: { vendorName: { contains: q, mode: 'insensitive' } } },
        { workOrder: { store: { storeName: { contains: q, mode: 'insensitive' } } } },
        ...(matchingSiteIds.length > 0 ? [{ workOrder: { siteId: { in: matchingSiteIds } } }] : [])
      ];
    }

    const rows = await prisma.grn.findMany({
      where,
      include: {
        workOrder: {
          include: {
            site: true,
            store: true
          }
        }
      },
      orderBy: { grnId: 'desc' }
    });

    await hydrateGrnsUsers(rows);

    return response.success(
      res,
      'GRNs retrieved successfully',
      rows.map((r) => serializeGrn(r, req))
    );
  } catch (error) {
    return response.serverError(res, 'Failed to fetch GRNs', error);
  }
};

export const getNextGrnNumber = async (req, res) => {
  try {
    if (!canReadDoc(req.user, 'GRN')) {
      return response.forbidden(res, 'User does not have access to this action');
    }

    let siteId = req.query.siteId ? Number(req.query.siteId) : null;
    let storeId = req.query.storeId ? Number(req.query.storeId) : null;

    if (req.query.workOrderId && (!siteId || !storeId)) {
      const wo = await prisma.workOrder.findUnique({
        where: { id: Number(req.query.workOrderId) },
        select: { siteId: true, storeId: true }
      });
      if (!wo) return response.notFound(res, 'Work order not found');
      siteId = wo.siteId;
      storeId = wo.storeId;
    }

    if (!Number.isFinite(siteId) || !Number.isFinite(storeId)) {
      return response.badRequest(res, 'siteId and storeId (or workOrderId) are required');
    }

    const { allowedSiteIds } = await resolveAllowedSites(req.user);
    if (!isSiteAllowed(allowedSiteIds, siteId)) {
      return response.forbidden(res, 'User does not have access to this site');
    }

    const [site, store, maxAgg, lookup] = await Promise.all([
      prisma.site.findUnique({ where: { siteId } }),
      prisma.store.findUnique({ where: { id: storeId } }),
      prisma.grn.aggregate({ _max: { grnId: true } }),
      getCentralSiteLookup(req.headers.authorization || null)
    ]);

    if (!site) return response.notFound(res, 'Site not found');
    if (!store) return response.notFound(res, 'Store not found');

    const resolvedSite = resolveCentralSiteForLocal(site, lookup);
    const nextSrNo = (maxAgg._max.grnId || 0) + 1;
    const padded = String(nextSrNo).padStart(3, '0');
    const { fy } = getISTDateParts();
    const grnNo = `${GRN_NUMBER_ORG_PREFIX}/${resolvedSite.siteCode}/GRN/${fy}/${store.storeCode}/${padded}`;

    return response.success(res, 'Next GRN number generated', {
      srNo: nextSrNo,
      fy,
      grnNo
    });
  } catch (error) {
    return response.serverError(res, 'Failed to generate next GRN number', error);
  }
};

export const checkDuplicateInvoice = async (req, res) => {
  try {
    if (!canReadDoc(req.user, 'GRN')) {
      return response.forbidden(res, 'User does not have access to this action');
    }

    const invoiceNo = String(req.query.invoiceNo || '').trim();
    const vendorCode = String(req.query.vendorCode || '').trim();
    const excludeGrnId = req.query.excludeGrnId ? Number(req.query.excludeGrnId) : null;

    if (!invoiceNo || !vendorCode) {
      return response.badRequest(res, 'invoiceNo and vendorCode are required');
    }

    const matches = await prisma.grn.findMany({
      where: {
        invoiceNo: { equals: invoiceNo, mode: 'insensitive' },
        status: { not: 'Cancel' },
        ...(Number.isFinite(excludeGrnId) ? { grnId: { not: excludeGrnId } } : {}),
        workOrder: { vendorCode }
      },
      include: {
        workOrder: {
          select: { id: true, workOrderNo: true, vendorName: true }
        }
      },
      orderBy: { grnId: 'desc' }
    });

    return response.success(res, 'Invoice duplicate check completed', {
      exists: matches.length > 0,
      matches: matches.map((m) => ({
        grnId: m.grnId,
        grnNo: m.grnNo,
        invoiceNo: m.invoiceNo,
        workOrderId: m.workOrder?.id,
        workOrderNo: m.workOrder?.workOrderNo,
        vendorName: m.workOrder?.vendorName
      }))
    });
  } catch (error) {
    return response.serverError(res, 'Failed to check duplicate invoice', error);
  }
};

export const getGrnById = async (req, res) => {
  try {
    if (!canReadDoc(req.user, 'GRN')) {
      return response.forbidden(res, 'User does not have access to GRNs');
    }

    const grnId = Number(req.params.grnId);
    if (!Number.isFinite(grnId)) {
      return response.badRequest(res, 'Invalid GRN ID');
    }

    const grn = await prisma.grn.findUnique({
      where: { grnId },
      include: grnFullInclude
    });

    if (!grn) {
      return response.notFound(res, 'GRN not found');
    }

    const { allowedSiteIds } = await resolveAllowedSites(req.user);
    if (!isSiteAllowed(allowedSiteIds, grn.workOrder.siteId)) {
      return response.forbidden(res, 'User does not have access to this site');
    }

    await hydrateGrnsUsers(grn);

    return response.success(res, 'GRN fetched successfully', serializeGrn(grn, req));
  } catch (error) {
    return response.serverError(res, 'Failed to fetch GRN details', error);
  }
};

export const createGrn = async (req, res) => {
  const uploadedFiles = req.uploadedFiles || [];
  try {
    if (!canCreateDoc(req.user, 'GRN')) {
      cleanupUploadedFiles(uploadedFiles);
      return response.forbidden(res, 'User does not have permission to create GRNs');
    }

    let data;
    try {
      data = parsePayload(req);
    } catch {
      cleanupUploadedFiles(uploadedFiles);
      return response.badRequest(res, 'Invalid JSON payload');
    }

    const errors = [];
    const workOrderId = Number(data.workOrderId);
    if (!Number.isFinite(workOrderId)) {
      errors.push({ field: 'workOrderId', message: 'Valid workOrderId is required' });
    }
    if (!data.invoiceNo || !String(data.invoiceNo).trim()) {
      errors.push({ field: 'invoiceNo', message: 'Invoice No is required' });
    }
    const invoiceDate = parseDateOnly(data.invoiceDate || data.inDate);
    if (!invoiceDate) {
      errors.push({ field: 'invoiceDate', message: 'Valid Invoice Date is required' });
    }
    if (!Array.isArray(data.items) || data.items.length === 0) {
      errors.push({ field: 'items', message: 'At least one item is required' });
    }
    if (data.freight) {
      const fTax = Number(data.freight.freightTax ?? data.freight.freight_tax ?? 0);
      if (!ALLOWED_FREIGHT_TAX_RATES.has(fTax)) {
        errors.push({ field: 'freight.freightTax', message: 'Freight tax must be 0, 5, 12, or 18' });
      }
      const fAmt = Number(data.freight.freightAmt ?? data.freight.freight_amt ?? 0);
      if (!Number.isFinite(fAmt) || fAmt < 0) {
        errors.push({ field: 'freight.freightAmt', message: 'Freight amount cannot be negative' });
      }
    }

    if (errors.length > 0) {
      cleanupUploadedFiles(uploadedFiles);
      return res.status(400).json({ success: false, message: 'Validation failed', errors });
    }

    const { allowedSiteIds } = await resolveAllowedSites(req.user);
    const { fy } = getISTDateParts();

    const createdGrn = await prisma.$transaction(async (tx) => {
      // Lock parent work order row
      const lockedWos = await tx.$queryRaw`
        SELECT id, site_id, store_id, status, approved_status
        FROM work_order_data
        WHERE id = ${workOrderId}
        FOR UPDATE
      `;
      if (!lockedWos || lockedWos.length === 0) {
        const err = new Error('Work order not found');
        err.statusCode = 404;
        throw err;
      }
      const lockedWo = lockedWos[0];

      if (!isSiteAllowed(allowedSiteIds, lockedWo.site_id)) {
        const err = new Error('User does not have access to this site');
        err.statusCode = 403;
        throw err;
      }

      if (lockedWo.approved_status !== 'Approved' || lockedWo.status === 'Closed' || lockedWo.status === 'Cancel') {
        const err = new Error('GRN can only be created against an Approved, non-Closed Work Order');
        err.statusCode = 409;
        throw err;
      }

      // Lock WO line items for concurrency-safe quantity updates
      const lockedItems = await tx.$queryRaw`
        SELECT id, qty, rate, discount_amt, tax_amt, um, received_qty
        FROM item
        WHERE work_order_data_id = ${workOrderId}
        ORDER BY id ASC
        FOR UPDATE
      `;
      const woItemMap = new Map(
        lockedItems.map((it) => [
          it.id,
          {
            id: it.id,
            qty: Number(it.qty),
            rate: Number(it.rate),
            discountAmt: Number(it.discount_amt),
            taxAmt: Number(it.tax_amt),
            um: it.um || '',
            receivedQty: Number(it.received_qty)
          }
        ])
      );

      const itemErrors = [];
      const grnItemsToCreate = [];

      data.items.forEach((raw, idx) => {
        const itemId = Number(raw.itemId);
        const rqty = round2(raw.receivedQty);
        if (!Number.isFinite(itemId) || !woItemMap.has(itemId)) {
          itemErrors.push({ field: `items[${idx}].itemId`, message: 'Item does not belong to this Work Order' });
          return;
        }
        if (!Number.isFinite(rqty) || rqty < 0) {
          itemErrors.push({ field: `items[${idx}].receivedQty`, message: 'Received qty must be >= 0' });
          return;
        }
        if (rqty === 0) return;

        const woItem = woItemMap.get(itemId);
        if (round2(woItem.receivedQty + rqty) > round2(woItem.qty)) {
          itemErrors.push({ field: `items[${idx}].receivedQty`, message: 'Received qty cannot exceed WO qty' });
          return;
        }

        const grnAmt = calculateGrnItemAmount(woItem, rqty);
        grnItemsToCreate.push({
          itemId,
          receivedQty: rqty,
          um: woItem.um,
          grnAmt
        });
        woItem.receivedQty = round2(woItem.receivedQty + rqty);
      });

      if (itemErrors.length > 0) {
        const err = new Error('Validation failed');
        err.statusCode = 400;
        err.errors = itemErrors;
        throw err;
      }

      if (grnItemsToCreate.length === 0) {
        const err = new Error('Validation failed');
        err.statusCode = 400;
        err.errors = [{ field: 'items', message: 'At least one item must have receivedQty > 0' }];
        throw err;
      }

      const computedFreight = calculateFreight(data.freight || {});
      const itemsSubtotal = grnItemsToCreate.reduce((acc, it) => round2(acc + it.grnAmt), 0);
      const netGrnAmt = round2(itemsSubtotal + computedFreight.netFreightAmt);

      // Advisory lock for atomic GRN numbering across concurrent submissions
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${GRN_ADVISORY_LOCK_KEY})`;
      const [site, store, maxRes, lookup] = await Promise.all([
        tx.site.findUnique({ where: { siteId: lockedWo.site_id } }),
        tx.store.findUnique({ where: { id: lockedWo.store_id } }),
        tx.$queryRaw`SELECT COALESCE(MAX(grn_id), 0) + 1 AS next_grn_id FROM grn`,
        getCentralSiteLookup(req.headers.authorization || null)
      ]);

      const resolvedSite = resolveCentralSiteForLocal(site, lookup);
      const nextGrnSrNo = Number(maxRes[0].next_grn_id);
      const padded = String(nextGrnSrNo).padStart(3, '0');
      const grnNo = `${GRN_NUMBER_ORG_PREFIX}/${resolvedSite.siteCode}/GRN/${fy}/${store.storeCode}/${padded}`;

      const grn = await tx.grn.create({
        data: {
          grnNo,
          invoiceNo: String(data.invoiceNo).trim(),
          inDate: invoiceDate,
          workOrderDataId: workOrderId,
          ...computedFreight,
          netGrnAmt,
          createdById: req.user.id,
          status: 'Pending',
          remarks: data.remarks ? String(data.remarks).trim() : null,
          items: {
            create: grnItemsToCreate
          },
          ...(uploadedFiles.length > 0
            ? {
                attachments: {
                  create: uploadedFiles.map((f) => ({
                    file: f.filename,
                    siteId: lockedWo.site_id
                  }))
                }
              }
            : {})
        }
      });

      for (const gi of grnItemsToCreate) {
        const updatedWoItem = woItemMap.get(gi.itemId);
        await tx.workOrderItem.update({
          where: { id: gi.itemId },
          data: { receivedQty: updatedWoItem.receivedQty }
        });
      }

      const nextWoStatus = computeWorkOrderStatusFromItems(Array.from(woItemMap.values()));
      await tx.workOrder.update({
        where: { id: workOrderId },
        data: { status: nextWoStatus }
      });

      return tx.grn.findUnique({
        where: { grnId: grn.grnId },
        include: grnFullInclude
      });
    });

    await hydrateGrnsUsers(createdGrn);

    return response.created(res, 'GRN created successfully', serializeGrn(createdGrn, req));
  } catch (error) {
    cleanupUploadedFiles(uploadedFiles);
    if (error.statusCode === 400) {
      return res.status(400).json({ success: false, message: error.message, errors: error.errors || [] });
    }
    if (error.statusCode === 403) return response.forbidden(res, error.message);
    if (error.statusCode === 404) return response.notFound(res, error.message);
    if (error.statusCode === 409) return res.status(409).json({ success: false, message: error.message });
    return response.serverError(res, 'Failed to create GRN', error);
  }
};

export const updateGrn = async (req, res) => {
  const uploadedFiles = req.uploadedFiles || [];
  try {
    if (!canUpdateDoc(req.user, 'GRN')) {
      cleanupUploadedFiles(uploadedFiles);
      return response.forbidden(res, 'User does not have permission to edit GRNs');
    }

    const grnId = Number(req.params.grnId);
    if (!Number.isFinite(grnId)) {
      cleanupUploadedFiles(uploadedFiles);
      return response.badRequest(res, 'Invalid GRN ID');
    }

    let data;
    try {
      data = parsePayload(req);
    } catch {
      cleanupUploadedFiles(uploadedFiles);
      return response.badRequest(res, 'Invalid JSON payload');
    }

    if (!Array.isArray(data.items) || data.items.length === 0) {
      cleanupUploadedFiles(uploadedFiles);
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: [{ field: 'items', message: 'At least one item is required' }]
      });
    }

    if (data.freight) {
      const fTax = Number(data.freight.freightTax ?? data.freight.freight_tax ?? 0);
      if (!ALLOWED_FREIGHT_TAX_RATES.has(fTax)) {
        cleanupUploadedFiles(uploadedFiles);
        return res.status(400).json({
          success: false,
          message: 'Validation failed',
          errors: [{ field: 'freight.freightTax', message: 'Freight tax must be 0, 5, 12, or 18' }]
        });
      }
    }

    const { allowedSiteIds } = await resolveAllowedSites(req.user);
    const deletedAttachmentIds = Array.isArray(data.deletedAttachmentIds)
      ? data.deletedAttachmentIds.map(Number).filter(Number.isFinite)
      : [];

    let filesToDelete = [];

    const updatedGrn = await prisma.$transaction(async (tx) => {
      const lockedGrns = await tx.$queryRaw`
        SELECT grn_id, work_order_data_id, status
        FROM grn
        WHERE grn_id = ${grnId}
        FOR UPDATE
      `;
      if (!lockedGrns || lockedGrns.length === 0) {
        const err = new Error('GRN not found');
        err.statusCode = 404;
        throw err;
      }
      const lockedGrn = lockedGrns[0];

      const lockedWos = await tx.$queryRaw`
        SELECT id, site_id, status
        FROM work_order_data
        WHERE id = ${lockedGrn.work_order_data_id}
        FOR UPDATE
      `;
      const lockedWo = lockedWos[0];

      if (!isSiteAllowed(allowedSiteIds, lockedWo.site_id)) {
        const err = new Error('User does not have access to this site');
        err.statusCode = 403;
        throw err;
      }

      if (lockedGrn.status !== 'Pending') {
        const err = new Error('Only Pending GRNs can be edited');
        err.statusCode = 409;
        throw err;
      }

      const lockedItems = await tx.$queryRaw`
        SELECT id, qty, rate, discount_amt, tax_amt, um, received_qty
        FROM item
        WHERE work_order_data_id = ${lockedWo.id}
        ORDER BY id ASC
        FOR UPDATE
      `;
      const woItemMap = new Map(
        lockedItems.map((it) => [
          it.id,
          {
            id: it.id,
            qty: Number(it.qty),
            rate: Number(it.rate),
            discountAmt: Number(it.discount_amt),
            taxAmt: Number(it.tax_amt),
            um: it.um || '',
            receivedQty: Number(it.received_qty)
          }
        ])
      );

      const oldGrnItems = await tx.grnItem.findMany({ where: { grnId } });
      const oldGrnItemByItemId = new Map(oldGrnItems.map((gi) => [gi.itemId, gi]));

      const itemErrors = [];
      const newItemsByItemId = new Map();

      data.items.forEach((raw, idx) => {
        const itemId = Number(raw.itemId);
        const newQty = round2(raw.receivedQty);
        if (!Number.isFinite(itemId) || !woItemMap.has(itemId)) {
          itemErrors.push({ field: `items[${idx}].itemId`, message: 'Item does not belong to this Work Order' });
          return;
        }
        if (!Number.isFinite(newQty) || newQty < 0) {
          itemErrors.push({ field: `items[${idx}].receivedQty`, message: 'Received qty must be >= 0' });
          return;
        }

        const woItem = woItemMap.get(itemId);
        const oldQty = Number(oldGrnItemByItemId.get(itemId)?.receivedQty || 0);
        const otherGrnsQty = Math.max(0, round2(woItem.receivedQty - oldQty));

        if (round2(otherGrnsQty + newQty) > round2(woItem.qty)) {
          itemErrors.push({ field: `items[${idx}].receivedQty`, message: 'Received qty cannot exceed WO qty' });
          return;
        }

        newItemsByItemId.set(itemId, newQty);
      });

      if (itemErrors.length > 0) {
        const err = new Error('Validation failed');
        err.statusCode = 400;
        err.errors = itemErrors;
        throw err;
      }

      // Ensure at least one item has > 0 qty
      let positiveCount = 0;
      for (const q of newItemsByItemId.values()) {
        if (q > 0) positiveCount++;
      }
      if (positiveCount === 0) {
        const err = new Error('Validation failed');
        err.statusCode = 400;
        err.errors = [{ field: 'items', message: 'At least one item must have receivedQty > 0' }];
        throw err;
      }

      // Apply deltas across all affected items
      let itemsSubtotal = 0;
      const allAffectedItemIds = new Set([...oldGrnItemByItemId.keys(), ...newItemsByItemId.keys()]);

      for (const itemId of allAffectedItemIds) {
        const woItem = woItemMap.get(itemId);
        const oldGi = oldGrnItemByItemId.get(itemId);
        const oldQty = Number(oldGi?.receivedQty || 0);
        const newQty = newItemsByItemId.has(itemId) ? newItemsByItemId.get(itemId) : 0;
        const otherGrnsQty = Math.max(0, round2(woItem.receivedQty - oldQty));
        const finalWoReceivedQty = round2(otherGrnsQty + newQty);

        woItem.receivedQty = finalWoReceivedQty;
        await tx.workOrderItem.update({
          where: { id: itemId },
          data: { receivedQty: finalWoReceivedQty }
        });

        if (newQty > 0) {
          const grnAmt = calculateGrnItemAmount(woItem, newQty);
          itemsSubtotal = round2(itemsSubtotal + grnAmt);
          if (oldGi) {
            await tx.grnItem.update({
              where: { id: oldGi.id },
              data: { receivedQty: newQty, grnAmt }
            });
          } else {
            await tx.grnItem.create({
              data: {
                grnId,
                itemId,
                receivedQty: newQty,
                um: woItem.um,
                grnAmt
              }
            });
          }
        } else if (oldGi) {
          await tx.grnItem.delete({ where: { id: oldGi.id } });
        }
      }

      const computedFreight = calculateFreight(data.freight || {});
      const netGrnAmt = round2(itemsSubtotal + computedFreight.netFreightAmt);

      if (deletedAttachmentIds.length > 0) {
        const toDelete = await tx.grnAttachment.findMany({
          where: { id: { in: deletedAttachmentIds }, grnId }
        });
        filesToDelete = toDelete.map((a) => a.file);
        await tx.grnAttachment.deleteMany({
          where: { id: { in: deletedAttachmentIds }, grnId }
        });
      }

      if (uploadedFiles.length > 0) {
        await tx.grnAttachment.createMany({
          data: uploadedFiles.map((f) => ({
            grnId,
            file: f.filename,
            siteId: lockedWo.site_id
          }))
        });
      }

      await tx.grn.update({
        where: { grnId },
        data: {
          ...computedFreight,
          netGrnAmt,
          updatedById: req.user.id,
          ...(data.remarks !== undefined ? { remarks: data.remarks ? String(data.remarks).trim() : null } : {})
        }
      });

      const nextWoStatus = computeWorkOrderStatusFromItems(Array.from(woItemMap.values()));
      await tx.workOrder.update({
        where: { id: lockedWo.id },
        data: { status: nextWoStatus }
      });

      return tx.grn.findUnique({
        where: { grnId },
        include: grnFullInclude
      });
    });

    for (const fname of filesToDelete) {
      deleteStoredFile(GRN_UPLOAD_DIR, fname);
    }

    await hydrateGrnsUsers(updatedGrn);

    return response.success(res, 'GRN updated successfully', serializeGrn(updatedGrn, req));
  } catch (error) {
    cleanupUploadedFiles(uploadedFiles);
    if (error.statusCode === 400) {
      return res.status(400).json({ success: false, message: error.message, errors: error.errors || [] });
    }
    if (error.statusCode === 403) return response.forbidden(res, error.message);
    if (error.statusCode === 404) return response.notFound(res, error.message);
    if (error.statusCode === 409) return res.status(409).json({ success: false, message: error.message });
    return response.serverError(res, 'Failed to update GRN', error);
  }
};

export const approveGrn = async (req, res) => {
  try {
    if (!canApproveDoc(req.user)) {
      return response.forbidden(res, 'User does not have WO_APPROVE permission to approve GRNs');
    }

    const grnId = Number(req.params.grnId);
    if (!Number.isFinite(grnId)) {
      return response.badRequest(res, 'Invalid GRN ID');
    }

    const existing = await prisma.grn.findUnique({
      where: { grnId },
      include: { workOrder: { select: { siteId: true } } }
    });
    if (!existing) {
      return response.notFound(res, 'GRN not found');
    }

    const { allowedSiteIds } = await resolveAllowedSites(req.user);
    if (!isSiteAllowed(allowedSiteIds, existing.workOrder.siteId)) {
      return response.forbidden(res, 'User does not have access to this site');
    }

    if (existing.status !== 'Pending') {
      return res.status(409).json({
        success: false,
        message: 'Only Pending GRNs can be approved'
      });
    }

    const updated = await prisma.grn.update({
      where: { grnId },
      data: {
        status: 'Approved',
        approvedById: req.user.id,
        approveDate: new Date()
      },
      include: grnFullInclude
    });

    await hydrateGrnsUsers(updated);

    return response.success(res, 'GRN approved successfully', serializeGrn(updated, req));
  } catch (error) {
    return response.serverError(res, 'Failed to approve GRN', error);
  }
};

export const cancelGrn = async (req, res) => {
  try {
    if (!canReadDoc(req.user, 'GRN')) {
      return response.forbidden(res, 'User does not have access to cancel GRNs');
    }

    const grnId = Number(req.params.grnId);
    if (!Number.isFinite(grnId)) {
      return response.badRequest(res, 'Invalid GRN ID');
    }

    const { allowedSiteIds } = await resolveAllowedSites(req.user);

    const cancelled = await prisma.$transaction(async (tx) => {
      const lockedGrns = await tx.$queryRaw`
        SELECT grn_id, work_order_data_id, status
        FROM grn
        WHERE grn_id = ${grnId}
        FOR UPDATE
      `;
      if (!lockedGrns || lockedGrns.length === 0) {
        const err = new Error('GRN not found');
        err.statusCode = 404;
        throw err;
      }
      const lockedGrn = lockedGrns[0];

      const lockedWos = await tx.$queryRaw`
        SELECT id, site_id, status
        FROM work_order_data
        WHERE id = ${lockedGrn.work_order_data_id}
        FOR UPDATE
      `;
      const lockedWo = lockedWos[0];

      if (!isSiteAllowed(allowedSiteIds, lockedWo.site_id)) {
        const err = new Error('User does not have access to this site');
        err.statusCode = 403;
        throw err;
      }

      if (lockedGrn.status === 'Cancel') {
        const err = new Error('GRN is already cancelled');
        err.statusCode = 409;
        throw err;
      }

      if (lockedGrn.status === 'Pending' && !canCancelPendingDoc(req.user, 'GRN')) {
        const err = new Error('User does not have permission to cancel a Pending GRN');
        err.statusCode = 403;
        throw err;
      }

      if (lockedGrn.status === 'Approved' && !canCancelApprovedDoc(req.user)) {
        const err = new Error('User does not have permission to cancel an Approved GRN');
        err.statusCode = 403;
        throw err;
      }

      const lockedItems = await tx.$queryRaw`
        SELECT id, qty, received_qty
        FROM item
        WHERE work_order_data_id = ${lockedWo.id}
        FOR UPDATE
      `;
      const woItemMap = new Map(
        lockedItems.map((it) => [it.id, { id: it.id, qty: Number(it.qty), receivedQty: Number(it.received_qty) }])
      );

      const grnItems = await tx.grnItem.findMany({ where: { grnId } });
      for (const gi of grnItems) {
        const woItem = woItemMap.get(gi.itemId);
        if (woItem) {
          const nextRec = Math.max(0, round2(woItem.receivedQty - Number(gi.receivedQty)));
          woItem.receivedQty = nextRec;
          await tx.workOrderItem.update({
            where: { id: gi.itemId },
            data: { receivedQty: nextRec }
          });
        }
      }

      await tx.grn.update({
        where: { grnId },
        data: {
          status: 'Cancel',
          cancelById: req.user.id,
          cancelDate: new Date()
        }
      });

      // Re-evaluate WO status (fixes legacy bug #8)
      if (lockedWo.status !== 'Cancel') {
        const nextWoStatus = computeWorkOrderStatusFromItems(Array.from(woItemMap.values()));
        await tx.workOrder.update({
          where: { id: lockedWo.id },
          data: { status: nextWoStatus }
        });
      }

      return tx.grn.findUnique({
        where: { grnId },
        include: grnFullInclude
      });
    });

    await hydrateGrnsUsers(cancelled);

    return response.success(res, 'GRN cancelled successfully', serializeGrn(cancelled, req));
  } catch (error) {
    if (error.statusCode === 403) return response.forbidden(res, error.message);
    if (error.statusCode === 404) return response.notFound(res, error.message);
    if (error.statusCode === 409) return res.status(409).json({ success: false, message: error.message });
    return response.serverError(res, 'Failed to cancel GRN', error);
  }
};

export const generateGrnPdf = async (req, res) => {
  try {
    if (!canReadDoc(req.user, 'GRN')) {
      return response.forbidden(res, 'User does not have access to print GRNs');
    }

    const grnId = Number(req.params.grnId);
    if (!Number.isFinite(grnId)) {
      return response.badRequest(res, 'Invalid GRN ID');
    }

    const grn = await prisma.grn.findUnique({
      where: { grnId },
      include: grnFullInclude
    });

    if (!grn) {
      return response.notFound(res, 'GRN not found');
    }

    const { allowedSiteIds } = await resolveAllowedSites(req.user);
    if (!isSiteAllowed(allowedSiteIds, grn.workOrder.siteId)) {
      return response.forbidden(res, 'User does not have access to this site');
    }

    await hydrateGrnsUsers(grn);

    return streamGrnPdf(grn, req.user, res);
  } catch (error) {
    if (!res.headersSent) {
      return response.serverError(res, 'Failed to generate GRN PDF', error);
    }
  }
};

export const listGrnDocs = async (req, res) => {
  try {
    if (!canReadDoc(req.user, 'GRN')) {
      return response.forbidden(res, 'User does not have access to GRN Documents');
    }

    const { allowedSiteIds } = await resolveAllowedSites(req.user);
    if (allowedSiteIds.length === 0) {
      return response.success(res, 'GRN documents retrieved successfully', []);
    }

    const { siteId } = req.query;
    let filterSiteIds = allowedSiteIds;
    if (siteId && String(siteId).toLowerCase() !== 'all') {
      if (!isSiteAllowed(allowedSiteIds, siteId)) {
        return response.forbidden(res, 'User does not have access to this site');
      }
      filterSiteIds = [Number(siteId)];
    }

    const docs = await prisma.grnAttachment.findMany({
      where: { siteId: { in: filterSiteIds } },
      include: {
        site: true,
        grn: {
          select: {
            grnId: true,
            grnNo: true,
            created: true,
            workOrder: {
              select: { id: true, workOrderNo: true }
            }
          }
        }
      },
      orderBy: { id: 'desc' }
    });

    await hydrateSiteOnRecords(docs, req.headers.authorization || null);

    const formatted = docs.map((d) => ({
      id: d.id,
      grnId: d.grnId,
      grnNo: d.grn?.grnNo || '',
      workOrderDataId: d.grn?.workOrder?.id || null,
      workOrderNo: d.grn?.workOrder?.workOrderNo || '',
      siteId: d.siteId,
      siteName: d.site?.siteName || '',
      file: d.file,
      uploadedAt: d.uploadedAt,
      fileUrl: toFullFileUrl(`uploads/grns/${d.file}`, req)
    }));

    return response.success(res, 'GRN documents retrieved successfully', formatted);
  } catch (error) {
    return response.serverError(res, 'Failed to fetch GRN documents', error);
  }
};

export const deleteGrnDoc = async (req, res) => {
  try {
    if (!canDeleteDoc(req.user, 'GRN')) {
      return response.forbidden(res, 'User does not have DELETE permission to delete GRN Documents');
    }

    const attachmentId = Number(req.params.attachmentId);
    if (!Number.isFinite(attachmentId)) {
      return response.badRequest(res, 'Invalid attachment ID');
    }

    const att = await prisma.grnAttachment.findUnique({
      where: { id: attachmentId },
      include: {
        grn: {
          include: { workOrder: { select: { siteId: true } } }
        }
      }
    });

    if (!att) {
      return response.notFound(res, 'Attachment not found');
    }

    const { allowedSiteIds } = await resolveAllowedSites(req.user);
    const effectiveSiteId = att.grn?.workOrder?.siteId || att.siteId;
    if (!isSiteAllowed(allowedSiteIds, effectiveSiteId)) {
      return response.forbidden(res, 'User does not have access to this site');
    }

    await prisma.grnAttachment.delete({ where: { id: attachmentId } });
    deleteStoredFile(GRN_UPLOAD_DIR, att.file);

    return response.success(res, 'GRN attachment deleted successfully');
  } catch (error) {
    return response.serverError(res, 'Failed to delete GRN attachment', error);
  }
};
