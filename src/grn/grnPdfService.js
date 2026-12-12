import PDFDocument from 'pdfkit';
import {
  convertToIndianCurrency,
  formatDateDdMmmYyyy,
  round2
} from '../workorder/workOrderUtils.js';
import { GRN_PDF_DEFAULTS } from '../config/grnConfig.js';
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
} from '../workorder/pdfShared.js';

/**
 * Generate GRN PDF and stream to HTTP response.
 */
export const streamGrnPdf = (grn, currentUser, res) => {
  const wo = grn.workOrder;
  const site = wo?.site;
  const headerImgPath = resolveHeaderImagePath(site);

  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: 18, bottom: 18, left: LEFT_MARGIN, right: RIGHT_MARGIN },
    bufferPages: true,
    autoFirstPage: true
  });

  const safeFileNo = String(grn.grnNo || grn.grnId).replace(/[^a-zA-Z0-9._-]+/g, '_');
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="GRN_${safeFileNo}.pdf"`);
  doc.pipe(res);

  let curY = drawHeaderBanner(doc, headerImgPath);

  doc.fontSize(12).font('Helvetica-Bold').fillColor('#0f172a')
    .text('Goods Receipt Note', LEFT_MARGIN, curY, { width: CONTENT_WIDTH, align: 'center' });
  curY += 18;

  doc.fontSize(8.5);
  doc.font('Helvetica-Bold').text('GRN.No:', LEFT_MARGIN, curY, { continued: true });
  doc.font('Helvetica').text(` ${grn.grnNo}`);
  doc.font('Helvetica-Bold').text('GRN Date:', 385, curY, { continued: true });
  doc.font('Helvetica').text(` ${formatDateDdMmmYyyy(grn.created)}`);
  curY += 14;

  doc.font('Helvetica-Bold').text('Invoice No:', LEFT_MARGIN, curY, { continued: true });
  doc.font('Helvetica').text(` ${grn.invoiceNo}`);
  doc.font('Helvetica-Bold').text('Invoice Date:', 385, curY, { continued: true });
  doc.font('Helvetica').text(` ${formatDateDdMmmYyyy(grn.inDate)}`);
  curY += 14;

  doc.font('Helvetica-Bold').text('Ref.Doc.No:', LEFT_MARGIN, curY, { continued: true });
  doc.font('Helvetica').text(` ${wo?.workOrderNo || '-'}`);
  doc.font('Helvetica-Bold').text('Ref Date:', 385, curY, { continued: true });
  doc.font('Helvetica').text(` ${formatDateDdMmmYyyy(wo?.workOrderDate)}`);
  curY += 16;

  doc.font('Helvetica-Bold').text('From,', LEFT_MARGIN, curY);
  curY += 12;
  doc.font('Helvetica-Bold').text(wo?.vendorName || '-', LEFT_MARGIN, curY, { width: CONTENT_WIDTH });
  curY += 12;
  if (wo?.vendorAddress) {
    const h = doc.heightOfString(wo.vendorAddress, { width: 340 });
    doc.font('Helvetica').text(wo.vendorAddress, LEFT_MARGIN, curY, { width: 340 });
    curY += h + 2;
  }
  const cityState = [wo?.city, wo?.state].filter(Boolean).join(', ');
  if (cityState) {
    doc.font('Helvetica').text(cityState, LEFT_MARGIN, curY);
    curY += 12;
  }
  if (wo?.vendorContact || wo?.vendorPhone) {
    doc.font('Helvetica-Bold').text('Kind Attn:- ', LEFT_MARGIN, curY, { continued: true });
    doc.font('Helvetica').text(`${wo.vendorContact || ''}${wo.vendorPhone ? ` (M) ${wo.vendorPhone}` : ''}`);
    curY += 14;
  }

  curY += 4;

  const cols = [
    { label: 'SR', width: 28, align: 'center' },
    { label: 'Item', width: 211, align: 'left' },
    { label: 'Actual Qty', width: 70, align: 'right' },
    { label: 'Pending Qty', width: 75, align: 'right' },
    { label: 'Rec. Qty', width: 75, align: 'center' },
    { label: 'Grn Amt', width: 80, align: 'right' }
  ];

  curY = ensureSpace(doc, curY, 45, headerImgPath);
  curY = drawTableHeader(doc, curY, cols);

  let itemSubtotal = 0;
  const items = grn.items || [];
  items.forEach((gi, idx) => {
    const woItem = gi.item || {};
    const actualQty = round2(Number(woItem.qty || 0));
    const totalReceived = round2(Number(woItem.receivedQty || 0));
    const pendingQty = round2(Math.max(0, actualQty - totalReceived));
    const recQty = round2(Number(gi.receivedQty || 0));
    const amt = round2(Number(gi.grnAmt || 0));
    itemSubtotal = round2(itemSubtotal + amt);

    doc.font('Helvetica').fontSize(8);
    const descH = doc.heightOfString(woItem.description || '-', { width: cols[1].width - 8 });
    const rowH = Math.max(20, descH + 8);

    if (curY + rowH > PAGE_CONTENT_BOTTOM) {
      doc.addPage();
      curY = drawHeaderBanner(doc, headerImgPath);
      curY = drawTableHeader(doc, curY, cols);
    }

    const values = [
      String(idx + 1),
      woItem.description || '-',
      actualQty.toFixed(2),
      pendingQty.toFixed(2),
      `${recQty.toFixed(2)}${gi.um ? ` ${gi.um}` : ''}`,
      amt.toFixed(2)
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

  const netFreightAmt = round2(Number(grn.netFreightAmt || 0));
  const totalGrnAmt = round2(Number(grn.netGrnAmt || itemSubtotal + netFreightAmt));

  const summaryRows = [
    { label: 'Item Subtotal', value: itemSubtotal.toFixed(2) },
    ...(netFreightAmt !== 0
      ? [{ label: `Freight Charges (Tax ${grn.freightTax || 0}%)`, value: netFreightAmt.toFixed(2) }]
      : []),
    { label: 'Total GRN Amount', value: totalGrnAmt.toFixed(2), bold: true }
  ];

  curY = ensureSpace(doc, curY, summaryRows.length * 16 + 24, headerImgPath);
  for (const sr of summaryRows) {
    doc.rect(LEFT_MARGIN, curY, 459, 16).stroke('#334155');
    doc.rect(LEFT_MARGIN + 459, curY, 80, 16).stroke('#334155');
    doc.font(sr.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8)
      .text(sr.label, LEFT_MARGIN + 4, curY + 4, { width: 451, align: 'right' });
    doc.text(sr.value, LEFT_MARGIN + 463, curY + 4, { width: 72, align: 'right' });
    curY += 16;
  }

  curY += 6;
  const words = convertToIndianCurrency(totalGrnAmt, 'grn');
  doc.font('Helvetica-Bold').fontSize(8.5).text(words, LEFT_MARGIN, curY, { width: CONTENT_WIDTH });
  curY = doc.y + 12;

  curY = ensureSpace(doc, curY, 65, headerImgPath);
  if (site?.billingAddress) {
    doc.font('Helvetica-Bold').fontSize(8.5).text('Billing At:', LEFT_MARGIN, curY);
    curY += 11;
    doc.font('Helvetica').fontSize(8).text(site.billingAddress, LEFT_MARGIN, curY, { width: CONTENT_WIDTH });
    curY = doc.y + 6;
  }

  if (wo?.contactPerson) {
    doc.font('Helvetica-Bold').fontSize(8).text('Contact Person:', LEFT_MARGIN, curY, { continued: true });
    doc.font('Helvetica').text(` ${wo.contactPerson}`);
    curY = doc.y + 10;
  }

  const signatory = site?.signatoryName || GRN_PDF_DEFAULTS.signatoryName;
  doc.font('Helvetica-Bold').fontSize(8.5).text(signatory, LEFT_MARGIN, curY, {
    width: CONTENT_WIDTH,
    align: 'right'
  });

  drawSharedFooterAllPages(doc, {
    creator: grn.createdBy,
    createdAt: grn.created,
    currentUser
  });

  doc.end();
};
