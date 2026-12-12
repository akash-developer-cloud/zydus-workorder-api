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
 * Generate Work Order PDF and stream to HTTP response.
 */
export const streamWorkOrderPdf = (wo, currentUser, res) => {
  const headerImgPath = resolveHeaderImagePath(wo.site);
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: 18, bottom: 18, left: LEFT_MARGIN, right: RIGHT_MARGIN },
    bufferPages: true,
    autoFirstPage: true
  });

  const safeFileNo = String(wo.workOrderNo || wo.id).replace(/[^a-zA-Z0-9._-]+/g, '_');
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="WorkOrder_${safeFileNo}.pdf"`);
  doc.pipe(res);

  let curY = drawHeaderBanner(doc, headerImgPath);

  doc.fontSize(12).font('Helvetica-Bold').fillColor('#0f172a')
    .text('Work Order', LEFT_MARGIN, curY, { width: CONTENT_WIDTH, align: 'center' });
  curY += 15;
  doc.fontSize(8).font('Helvetica')
    .text(WO_PDF_DEFAULTS.jurisdictionSubtitle, LEFT_MARGIN, curY, { width: CONTENT_WIDTH, align: 'center' });
  curY += 16;

  doc.fontSize(8.5).font('Helvetica-Bold').text('Ref.No:', LEFT_MARGIN, curY, { continued: true });
  doc.font('Helvetica').text(` ${wo.workOrderNo}`);
  doc.font('Helvetica-Bold').text('Date:', 405, curY, { continued: true });
  doc.font('Helvetica').text(` ${formatDateDdMmmYyyy(wo.workOrderDate)}`);
  curY += 16;

  doc.font('Helvetica-Bold').text('To,', LEFT_MARGIN, curY);
  curY += 12;
  doc.font('Helvetica-Bold').text(`M/S. ${wo.vendorName}`, LEFT_MARGIN, curY, { width: CONTENT_WIDTH });
  curY += 12;
  if (wo.vendorAddress) {
    const addrHeight = doc.heightOfString(wo.vendorAddress, { width: 340 });
    doc.font('Helvetica').text(wo.vendorAddress, LEFT_MARGIN, curY, { width: 340 });
    curY += addrHeight + 2;
  }
  const cityState = [wo.city, wo.state].filter(Boolean).join(', ');
  if (cityState) {
    doc.font('Helvetica').text(cityState, LEFT_MARGIN, curY);
    curY += 12;
  }
  if (wo.vendorContact || wo.vendorPhone) {
    doc.font('Helvetica-Bold').text('Kind Attn:- ', LEFT_MARGIN, curY, { continued: true });
    doc.font('Helvetica').text(`${wo.vendorContact || ''}${wo.vendorPhone ? ` (M) ${wo.vendorPhone}` : ''}`);
    curY += 14;
  }

  curY += 2;
  doc.font('Helvetica-Bold').text('Sub:', LEFT_MARGIN, curY, { continued: true });
  doc.font('Helvetica').text(` ${wo.sub}`, { width: CONTENT_WIDTH });
  curY = doc.y + 4;

  if (wo.reference) {
    doc.font('Helvetica-Bold').text('Reference:', LEFT_MARGIN, curY, { continued: true });
    doc.font('Helvetica').text(
      ` ${wo.reference}${wo.refDate ? ` Dated: ${formatDateDdMmmYyyy(wo.refDate)}` : ''}`
    );
    curY = doc.y + 4;
  }

  doc.font('Helvetica').text(`In reference, we are pleased to issue ${wo.sub}`, LEFT_MARGIN, curY, {
    width: CONTENT_WIDTH
  });
  curY = doc.y + 10;

  const cols = [
    { label: 'SR', width: 28, align: 'center' },
    { label: 'Description', width: 205, align: 'left' },
    { label: 'Qty', width: 62, align: 'center' },
    { label: 'Rates', width: 65, align: 'right' },
    { label: 'Amount', width: 70, align: 'right' },
    { label: 'Tax%', width: 42, align: 'right' },
    { label: 'Tot. Amt.', width: 67, align: 'right' }
  ];

  curY = ensureSpace(doc, curY, 45, headerImgPath);
  curY = drawTableHeader(doc, curY, cols);

  let grossSum = 0;
  let discSum = 0;
  let taxSum = 0;
  let netItemSum = 0;

  const items = wo.items || [];
  items.forEach((it, idx) => {
    const qty = Number(it.qty) || 0;
    const rate = Number(it.rate) || 0;
    const gross = round2(qty * rate);
    const disc = round2(Number(it.discountAmt) || 0);
    const tax = round2(Number(it.taxAmt) || 0);
    const net = round2(Number(it.netAmt) || 0);

    grossSum = round2(grossSum + gross);
    discSum = round2(discSum + disc);
    taxSum = round2(taxSum + tax);
    netItemSum = round2(netItemSum + net);

    doc.font('Helvetica').fontSize(8);
    const descH = doc.heightOfString(it.description || '-', { width: cols[1].width - 8 });
    const rowH = Math.max(20, descH + 8);

    if (curY + rowH > PAGE_CONTENT_BOTTOM) {
      doc.addPage();
      curY = drawHeaderBanner(doc, headerImgPath);
      curY = drawTableHeader(doc, curY, cols);
    }

    const values = [
      String(idx + 1),
      it.description || '-',
      `${qty.toFixed(2)}${it.um ? ` ${it.um}` : ''}`,
      rate.toFixed(2),
      gross.toFixed(2),
      `${Number(it.tax || 0).toFixed(0)}%`,
      net.toFixed(2)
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

  const freight = wo.freight;
  const netFreightAmt = round2(Number(freight?.netFreightAmt || 0));
  const totalNetAmount = round2(Number(wo.workOrderAmt || netItemSum + netFreightAmt));

  const summaryRows = [
    { label: 'Total', value: grossSum.toFixed(2) },
    ...(discSum > 0 ? [{ label: 'Disc', value: discSum.toFixed(2) }] : []),
    { label: 'Tax', value: taxSum.toFixed(2) },
    { label: 'Net Total', value: netItemSum.toFixed(2) },
    ...(netFreightAmt !== 0
      ? [{ label: `Freight Charges (Tax ${freight?.freightTax || 0}%)`, value: netFreightAmt.toFixed(2) }]
      : []),
    { label: 'Total Net Amount', value: totalNetAmount.toFixed(2), bold: true }
  ];

  curY = ensureSpace(doc, curY, summaryRows.length * 16 + 24, headerImgPath);
  for (const sr of summaryRows) {
    doc.rect(LEFT_MARGIN, curY, 472, 16).stroke('#334155');
    doc.rect(LEFT_MARGIN + 472, curY, 67, 16).stroke('#334155');
    doc.font(sr.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8)
      .text(sr.label, LEFT_MARGIN + 4, curY + 4, { width: 464, align: 'right' });
    doc.text(sr.value, LEFT_MARGIN + 476, curY + 4, { width: 59, align: 'right' });
    curY += 16;
  }

  curY += 6;
  const words = convertToIndianCurrency(totalNetAmount, 'wo');
  doc.font('Helvetica-Bold').fontSize(8.5).text(words, LEFT_MARGIN, curY, { width: CONTENT_WIDTH });
  curY = doc.y + 10;

  const customTerms = wo.terms || [];
  const clauses = [
    ...customTerms.map((t) => ({ title: t.code, body: t.termCondition })),
    ...(wo.penalty ? [{ title: 'Penalty', body: wo.penalty }] : []),
    ...(wo.indemnity ? [{ title: 'Indemnity Clause', body: wo.indemnity }] : []),
    ...(wo.termination ? [{ title: 'Termination Clause', body: wo.termination }] : []),
    ...(wo.governing ? [{ title: 'Governing Law and Jurisdiction', body: wo.governing }] : []),
    ...(wo.safetyClause ? [{ title: 'Safety Clause', body: wo.safetyClause }] : [])
  ];

  if (clauses.length > 0) {
    curY = ensureSpace(doc, curY, 26, headerImgPath);
    doc.font('Helvetica-Bold').fontSize(9).text('Terms & Conditions:', LEFT_MARGIN, curY);
    curY += 14;

    for (const c of clauses) {
      doc.fontSize(8);
      const bodyH = doc.heightOfString(`${c.title}: ${c.body}`, { width: CONTENT_WIDTH });
      curY = ensureSpace(doc, curY, bodyH + 6, headerImgPath);
      doc.font('Helvetica-Bold').text(`${c.title}: `, LEFT_MARGIN, curY, { continued: true, width: CONTENT_WIDTH });
      doc.font('Helvetica').text(c.body, { width: CONTENT_WIDTH });
      curY = doc.y + 4;
    }
  }

  curY += 6;
  curY = ensureSpace(doc, curY, 65, headerImgPath);

  if (wo.site?.billingAddress) {
    doc.font('Helvetica-Bold').fontSize(8.5).text('Billing At:', LEFT_MARGIN, curY);
    curY += 11;
    doc.font('Helvetica').fontSize(8).text(wo.site.billingAddress, LEFT_MARGIN, curY, { width: CONTENT_WIDTH });
    curY = doc.y + 6;
  }

  if (wo.contactPerson) {
    doc.font('Helvetica-Bold').fontSize(8).text('Contact Person:', LEFT_MARGIN, curY, { continued: true });
    doc.font('Helvetica').text(` ${wo.contactPerson}`);
    curY = doc.y + 10;
  }

  const signatory = wo.site?.signatoryName || WO_PDF_DEFAULTS.signatoryName;
  doc.font('Helvetica-Bold').fontSize(8.5).text(signatory, LEFT_MARGIN, curY, {
    width: CONTENT_WIDTH,
    align: 'right'
  });

  drawSharedFooterAllPages(doc, {
    creator: wo.createdBy,
    createdAt: wo.created,
    currentUser
  });

  doc.end();
};
