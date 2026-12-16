import ExcelJS from 'exceljs';
import prisma from '../config/prisma.js';
import response from '../utils/response.js';
import { resolveAllowedSites, isSiteAllowed, canReadReports, hydrateSiteOnRecords } from '../workorder/siteAccess.js';
import { fetchZydusUsersByIds } from '../services/zydusAppService.js';
import {
  formatDateDmy,
  getDisplayApprovedStatus,
  getISTDateParts,
  parseDateOnly,
  round2,
  toISTDayBounds
} from '../workorder/workOrderUtils.js';

const buildReportRows = async ({ type, siteIds, fromDate, toDate, vendorCode, storeId }) => {
  const { isoDate } = getISTDateParts();
  const effectiveFrom = fromDate || isoDate;
  const effectiveTo = toDate || isoDate;

  if (type === 'awo' || type === 'wo') {
    const startDt = parseDateOnly(effectiveFrom);
    const endDt = parseDateOnly(effectiveTo);
    if (!startDt || !endDt) {
      throw new Error('Invalid fromDate or toDate');
    }

    const woWhere = {
      siteId: { in: siteIds },
      workOrderDate: { gte: startDt, lte: endDt },
      ...(vendorCode ? { vendorCode: String(vendorCode).trim() } : {}),
      ...(storeId ? { storeId: Number(storeId) } : {}),
      ...(type === 'wo' ? { status: { notIn: ['Closed', 'Cancel'] } } : {})
    };

    const items = await prisma.workOrderItem.findMany({
      where: {
        workOrder: woWhere
      },
      include: {
        workOrder: {
          include: {
            site: true,
            store: true
          }
        }
      },
      orderBy: [{ workOrderDataId: 'desc' }, { id: 'asc' }]
    });

    const filtered = type === 'wo'
      ? items.filter((it) => round2(it.qty) !== round2(it.receivedQty))
      : items;

    const [userMap] = await Promise.all([
      fetchZydusUsersByIds(filtered.map((it) => it.workOrder?.createdById)),
      hydrateSiteOnRecords(filtered.map((it) => it.workOrder).filter(Boolean))
    ]);

    return filtered.map((it, idx) => {
      const qty = round2(it.qty);
      const receivedQty = round2(it.receivedQty);
      const pendingQty = round2(Math.max(0, qty - receivedQty));
      const wo = it.workOrder;
      const creator = wo.createdById ? userMap.get(String(wo.createdById)) : null;
      return {
        srNo: idx + 1,
        workOrderId: wo.id,
        siteName: wo.site?.siteName || '',
        workOrderNo: wo.workOrderNo,
        workOrderDate: wo.workOrderDate.toISOString().split('T')[0],
        workOrderDateFormatted: formatDateDmy(wo.workOrderDate),
        sub: wo.sub || '',
        reference: wo.reference || '',
        refDate: wo.refDate ? wo.refDate.toISOString().split('T')[0] : '',
        refDateFormatted: wo.refDate ? formatDateDmy(wo.refDate) : '',
        vendorCode: wo.vendorCode,
        vendorName: wo.vendorName,
        storeName: wo.store?.storeName || '',
        description: it.description,
        qty,
        um: it.um,
        rate: Number(it.rate),
        discountAmt: Number(it.discountAmt),
        tax: Number(it.tax),
        taxAmt: Number(it.taxAmt),
        netAmt: Number(it.netAmt),
        receivedQty,
        pendingQty,
        status: wo.status,
        approvedStatus: getDisplayApprovedStatus(wo),
        createdBy: creator?.name || creator?.username || ''
      };
    });
  }

  if (type === 'grn') {
    const startBounds = toISTDayBounds(effectiveFrom);
    const endBounds = toISTDayBounds(effectiveTo);
    if (!startBounds || !endBounds) {
      throw new Error('Invalid fromDate or toDate');
    }

    const grnItems = await prisma.grnItem.findMany({
      where: {
        grnAmt: { not: 0 },
        grn: {
          created: { gte: startBounds.start, lte: endBounds.end },
          workOrder: {
            siteId: { in: siteIds },
            ...(vendorCode ? { vendorCode: String(vendorCode).trim() } : {}),
            ...(storeId ? { storeId: Number(storeId) } : {})
          }
        }
      },
      include: {
        item: true,
        grn: {
          include: {
            workOrder: {
              include: {
                site: true,
                store: true
              }
            }
          }
        }
      },
      orderBy: [{ grnId: 'desc' }, { id: 'asc' }]
    });

    const [grnUserMap] = await Promise.all([
      fetchZydusUsersByIds(grnItems.map((gi) => gi.grn?.createdById)),
      hydrateSiteOnRecords(grnItems.map((gi) => gi.grn).filter(Boolean))
    ]);
    const seenGrnIds = new Set();
    return grnItems.map((gi, idx) => {
      const g = gi.grn;
      const wo = g.workOrder;
      const creator = g.createdById ? grnUserMap.get(String(g.createdById)) : null;
      const isFirstForGrn = !seenGrnIds.has(g.grnId);
      seenGrnIds.add(g.grnId);
      const netFreightAmt = isFirstForGrn ? Number(g.netFreightAmt) : 0;

      return {
        srNo: idx + 1,
        grnId: g.grnId,
        grnNo: g.grnNo,
        grnDateFormatted: formatDateDmy(g.created),
        invoiceNo: g.invoiceNo,
        invoiceDate: g.inDate.toISOString().split('T')[0],
        invoiceDateFormatted: formatDateDmy(g.inDate),
        workOrderNo: wo?.workOrderNo || '',
        reference: wo?.reference || '',
        refDate: wo?.refDate ? wo.refDate.toISOString().split('T')[0] : '',
        refDateFormatted: wo?.refDate ? formatDateDmy(wo.refDate) : '',
        siteName: wo?.site?.siteName || '',
        vendorCode: wo?.vendorCode || '',
        vendorName: wo?.vendorName || '',
        storeName: wo?.store?.storeName || '',
        description: gi.item?.description || '',
        orderedQty: Number(gi.item?.qty || 0),
        receivedQty: Number(gi.receivedQty),
        um: gi.um,
        grnAmt: Number(gi.grnAmt),
        netFreightAmt,
        netGrnAmt: Number(g.netGrnAmt),
        status: g.status,
        createdBy: creator?.name || creator?.username || ''
      };
    });
  }

  throw new Error('Invalid report type. Expected awo, wo, or grn.');
};

export const getWoGrnReport = async (req, res) => {
  try {
    if (!canReadReports(req.user)) {
      return response.forbidden(res, 'User does not have WO_REPORTS_READ permission to access reports');
    }
    const { type = 'awo', siteId, fromDate, toDate, vendorCode, storeId } = req.query;
    if (!['awo', 'wo', 'grn'].includes(String(type))) {
      return response.badRequest(res, 'Report type must be one of: awo, wo, grn');
    }

    const { allowedSiteIds } = await resolveAllowedSites(req.user);
    if (allowedSiteIds.length === 0) {
      return response.success(res, 'Report fetched successfully', []);
    }

    let filterSiteIds = allowedSiteIds;
    if (siteId && String(siteId).toLowerCase() !== 'all') {
      if (!isSiteAllowed(allowedSiteIds, siteId)) {
        return response.forbidden(res, 'User does not have access to this site');
      }
      filterSiteIds = [Number(siteId)];
    }

    const rows = await buildReportRows({
      type: String(type),
      siteIds: filterSiteIds,
      fromDate,
      toDate,
      vendorCode,
      storeId
    });

    return response.success(res, 'Report fetched successfully', rows);
  } catch (error) {
    return response.serverError(res, error.message || 'Failed to generate report', error);
  }
};

export const exportWoGrnReportExcel = async (req, res) => {
  try {
    if (!canReadReports(req.user)) {
      return response.forbidden(res, 'User does not have WO_REPORTS_READ permission to export reports');
    }
    const { type = 'awo', siteId, fromDate, toDate, vendorCode, storeId } = req.query;
    if (!['awo', 'wo', 'grn'].includes(String(type))) {
      return response.badRequest(res, 'Report type must be one of: awo, wo, grn');
    }

    const { allowedSiteIds } = await resolveAllowedSites(req.user);
    let filterSiteIds = allowedSiteIds;
    if (siteId && String(siteId).toLowerCase() !== 'all') {
      if (!isSiteAllowed(allowedSiteIds, siteId)) {
        return response.forbidden(res, 'User does not have access to this site');
      }
      filterSiteIds = [Number(siteId)];
    }

    const rows = filterSiteIds.length > 0
      ? await buildReportRows({ type: String(type), siteIds: filterSiteIds, fromDate, toDate, vendorCode, storeId })
      : [];

    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Work Order Data');

    if (type === 'grn') {
      sheet.columns = [
        { header: 'Sr.No', key: 'srNo', width: 8 },
        { header: 'Site', key: 'siteName', width: 18 },
        { header: 'Ref.', key: 'reference', width: 18 },
        { header: 'Ref Date', key: 'refDateFormatted', width: 14 },
        { header: 'Work Order No', key: 'workOrderNo', width: 28 },
        { header: 'GRN No', key: 'grnNo', width: 28 },
        { header: 'GRN Date', key: 'grnDateFormatted', width: 14 },
        { header: 'Invoice No', key: 'invoiceNo', width: 18 },
        { header: 'Invoice Date', key: 'invoiceDateFormatted', width: 14 },
        { header: 'Store', key: 'storeName', width: 20 },
        { header: 'Vendor', key: 'vendorName', width: 28 },
        { header: 'Description', key: 'description', width: 32 },
        { header: 'Received Qty', key: 'receivedQty', width: 14 },
        { header: 'UM', key: 'um', width: 10 },
        { header: 'GRN Amt', key: 'grnAmt', width: 14 },
        { header: 'Freight Amt', key: 'netFreightAmt', width: 14 },
        { header: 'Status', key: 'status', width: 14 },
        { header: 'Created By', key: 'createdBy', width: 20 }
      ];
    } else {
      sheet.columns = [
        { header: 'Sr.No', key: 'srNo', width: 8 },
        { header: 'Site', key: 'siteName', width: 18 },
        { header: 'Work Order No', key: 'workOrderNo', width: 28 },
        { header: 'Order Date', key: 'workOrderDateFormatted', width: 14 },
        ...(type === 'awo' ? [{ header: 'Subject', key: 'sub', width: 28 }] : []),
        { header: 'Ref.', key: 'reference', width: 18 },
        { header: 'Ref Date', key: 'refDateFormatted', width: 14 },
        { header: 'Store', key: 'storeName', width: 20 },
        { header: 'Vendor', key: 'vendorName', width: 28 },
        { header: 'Description', key: 'description', width: 32 },
        { header: 'Qty', key: 'qty', width: 12 },
        { header: 'UM', key: 'um', width: 10 },
        { header: 'Rate', key: 'rate', width: 12 },
        { header: 'Discount Amt', key: 'discountAmt', width: 14 },
        { header: 'Tax %', key: 'tax', width: 10 },
        { header: 'Tax Amt', key: 'taxAmt', width: 12 },
        { header: 'Net Amt', key: 'netAmt', width: 14 },
        { header: 'Received Qty', key: 'receivedQty', width: 14 },
        { header: 'Pending Qty', key: 'pendingQty', width: 14 },
        { header: 'Status', key: 'status', width: 16 },
        { header: 'Approve Status', key: 'approvedStatus', width: 16 },
        { header: 'Created By', key: 'createdBy', width: 20 }
      ];
    }

    sheet.getRow(1).font = { bold: true };
    rows.forEach((r) => sheet.addRow(r));

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="Work_Order_Data_${type}.xlsx"`);
    await workbook.xlsx.write(res);
    res.end();
  } catch (error) {
    return response.serverError(res, 'Failed to export report', error);
  }
};
