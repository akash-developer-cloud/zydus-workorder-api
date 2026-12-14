import PDFDocument from 'pdfkit';
import {
  convertToIndianCurrency,
  formatDateDdMmmYyyy,
  round2
} from './workOrderUtils.js';
import { WO_PDF_DEFAULTS } from '../config/workOrderConfig.js';
import {
  CONTENT_WIDTH,
  LEFT_MARGIN,
  PAGE_CONTENT_BOTTOM,
  RIGHT_MARGIN,
  drawHeaderBanner,
  drawSharedFooterAllPages,
  drawTableHeader,
  ensureSpace,
  resolveHeaderImagePath
} from './pdfShared.js';

/**
 * Generate HINAI Purchase Order PDF and stream to HTTP response.
 */
export const streamHinaiPoPdf = (po, currentUser, res) => {
  const siteHint = po.orgstructid ? { siteId: Number(po.orgstructid) } : null;
  const headerImgPath = resolveHeaderImagePath(siteHint);

  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: 18, bottom: 18, left: LEFT_MARGIN, right: RIGHT_MARGIN },
    bufferPages: true,
    autoFirstPage: true
  });

  const safeFileNo = String(po.poNumber || 'PO').replace(/[^a-zA-Z0-9._-]+/g, '_');
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="HINAI_PO_${safeFileNo}.pdf"`);
  doc.pipe(res);

  let curY = drawHeaderBanner(doc, headerImgPath);

  doc.fontSize(12).font('Helvetica-Bold').fillColor('#0f172a')
    .text('Purchase Order (HINAI)', LEFT_MARGIN, curY, { width: CONTENT_WIDTH, align: 'center' });
  curY += 15;
  doc.fontSize(8).font('Helvetica')
    .text(WO_PDF_DEFAULTS.jurisdictionSubtitle, LEFT_MARGIN, curY, { width: CONTENT_WIDTH, align: 'center' });
  curY += 16;

  doc.fontSize(8.5);
  doc.font('Helvetica-Bold').text('PO No:', LEFT_MARGIN, curY, { continued: true });
  doc.font('Helvetica').text(` ${po.poNumber || '-'}`);
  doc.font('Helvetica-Bold').text('PO Date:', 395, curY, { continued: true });
  doc.font('Helvetica').text(` ${formatDateDdMmmYyyy(po.poDate)}`);
  curY += 14;

  doc.font('Helvetica-Bold').text('Vendor:', LEFT_MARGIN, curY, { continued: true });
  doc.font('Helvetica').text(` ${po.vendorName || '-'}`);
  doc.font('Helvetica-Bold').text('Store:', 395, curY, { continued: true });
  doc.font('Helvetica').text(` ${po.storeName || '-'}`);
  curY += 14;

  doc.font('Helvetica-Bold').text('Approval Status:', LEFT_MARGIN, curY, { continued: true });
  doc.font('Helvetica').text(` ${po.approvalStatus || '-'}`);
  doc.font('Helvetica-Bold').text('Document Status:', 395, curY, { continued: true });
  doc.font('Helvetica').text(` ${po.documentStatus || '-'}`);
  curY += 14;

  if (po.remarks) {
    doc.font('Helvetica-Bold').text('Remarks:', LEFT_MARGIN, curY, { continued: true });
    doc.font('Helvetica').text(` ${po.remarks}`, { width: CONTENT_WIDTH - 48 });
    curY = doc.y + 6;
  } else {
    curY += 4;
  }

  const cols = [
    { label: 'SR', width: 26, align: 'center' },
    { label: 'Code', width: 68, align: 'left' },
    { label: 'Description', width: 165, align: 'left' },
    { label: 'UOM', width: 42, align: 'center' },
    { label: 'Qty', width: 52, align: 'right' },
    { label: 'Rate', width: 58, align: 'right' },
    { label: 'Tax Amt', width: 56, align: 'right' },
    { label: 'Net Amt', width: 72, align: 'right' }
  ];

  curY = ensureSpace(doc, curY, 45, headerImgPath);
  curY = drawTableHeader(doc, curY, cols);

  let totalNet = 0;
  let totalTax = 0;
  let totalQty = 0;

  const items = Array.isArray(po.lineItems) ? po.lineItems : [];
  items.forEach((it, idx) => {
    const qty = round2(Number(it.orderedQty ?? it.quantity ?? 0));
    const rate = round2(Number(it.rate || 0));
    const taxAmt = round2(Number(it.taxAmount || 0));
    const netAmt = round2(Number(it.netAmount || 0));
    const desc = it.itemDescription || it.itemName || '-';

    totalQty = round2(totalQty + qty);
    totalTax = round2(totalTax + taxAmt);
    totalNet = round2(totalNet + netAmt);

    doc.font('Helvetica').fontSize(8);
    const descH = doc.heightOfString(desc, { width: cols[2].width - 8 });
    const rowH = Math.max(20, descH + 8);

    if (curY + rowH > PAGE_CONTENT_BOTTOM) {
      doc.addPage();
      curY = drawHeaderBanner(doc, headerImgPath);
      curY = drawTableHeader(doc, curY, cols);
    }

    const values = [
      String(idx + 1),
      it.itemCode || '-',
      desc,
      it.uom || '-',
      qty.toFixed(2),
      rate.toFixed(2),
      taxAmt.toFixed(2),
      netAmt.toFixed(2)
    ];

    let x = LEFT_MARGIN;
    values.forEach((val, colIdx) => {
      const c = cols[colIdx];
      doc.rect(x, curY, c.width, rowH).stroke('#334155');
      doc.fillColor('#0f172a').text(val, x + 4, curY + 5, {
        width: c.width - 8,
        align: c.align
      });
      x += c.width;
    });
    curY += rowH;
  });

  const grandTotal = round2(Number(po.totalAmount || totalNet));
  const summaryRows = [
    { label: 'Total Qty', value: totalQty.toFixed(2) },
    { label: 'Total Tax', value: totalTax.toFixed(2) },
    { label: 'Total Net Amount', value: grandTotal.toFixed(2), bold: true }
  ];

  curY = ensureSpace(doc, curY, summaryRows.length * 16 + 24, headerImgPath);
  for (const sr of summaryRows) {
    doc.rect(LEFT_MARGIN, curY, 467, 16).stroke('#334155');
    doc.rect(LEFT_MARGIN + 467, curY, 72, 16).stroke('#334155');
    doc.font(sr.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8)
      .text(sr.label, LEFT_MARGIN + 4, curY + 4, { width: 459, align: 'right' });
    doc.text(sr.value, LEFT_MARGIN + 471, curY + 4, { width: 64, align: 'right' });
    curY += 16;
  }

  curY += 6;
  const words = convertToIndianCurrency(grandTotal, 'wo');
  doc.font('Helvetica-Bold').fontSize(8.5).text(words, LEFT_MARGIN, curY, { width: CONTENT_WIDTH });
  curY = doc.y + 14;

  curY = ensureSpace(doc, curY, 30, headerImgPath);
  doc.font('Helvetica-Bold').fontSize(8.5).text(WO_PDF_DEFAULTS.signatoryName, LEFT_MARGIN, curY, {
    width: CONTENT_WIDTH,
    align: 'right'
  });

  drawSharedFooterAllPages(doc, {
    creator: { name: po.createdBy || 'HINAI' },
    createdAt: po.poDate || new Date(),
    currentUser
  });

  doc.end();
};
