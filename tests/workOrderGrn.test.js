import test, { describe, before, after } from 'node:test';
import assert from 'node:assert';
import jwt from 'jsonwebtoken';
import app from '../src/app.js';
import prisma from '../src/config/prisma.js';
import { resolveZydusUser } from '../src/services/zydusAppService.js';
import {
  calculateGrnItemAmount,
  calculateWorkOrderItem,
  convertToIndianCurrency,
  getISTDateParts
} from '../src/workorder/workOrderUtils.js';
import { streamHinaiPoPdf } from '../src/workorder/hinaiPoPdfService.js';
import { Writable } from 'node:stream';

describe('Work Order & GRN Management API', () => {
  let server;
  let baseUrl;
  let superAdmin;
  let restrictedUser;
  let superAdminToken;
  let restrictedToken;
  let storeEng;
  let createdWoId;
  let createdWoIdForCancel;
  let createdGrnId;
  let createdWoAttachmentId;
  let createdGrnAttachmentId;
  let woItem1Id;

  const jwtSecret = process.env.JWT_SECRET || 'f8e58beca9b6aee6f4e2efa97a3880856d87da7bb1a98d25db1fdc89645dc2da';

  before(async () => {
    await new Promise((resolve) => {
      server = app.listen(0, () => {
        const port = server.address().port;
        baseUrl = `http://localhost:${port}/api/v1`;
        resolve();
      });
    });

    superAdmin = await resolveZydusUser(['10000717', '12308014']);
    assert.ok(superAdmin, 'Central ZydusApp SUPER_ADMIN user must exist');

    superAdminToken = jwt.sign(
      { id: superAdmin.id, username: superAdmin.username, isSuperAdmin: true },
      jwtSecret,
      { expiresIn: '1h' }
    );

    // Non-admin WORKORDER user in zydusapp assigned ONLY to site_id = 2 (Ahmedabad)
    restrictedUser = await resolveZydusUser(['10001340']);
    assert.ok(restrictedUser, 'Central ZydusApp WORKORDER site-scoped user (10001340) must exist');

    restrictedToken = jwt.sign(
      { id: restrictedUser.id, username: restrictedUser.username, isSuperAdmin: false },
      jwtSecret,
      { expiresIn: '1h' }
    );

    storeEng = await prisma.store.findFirst({ where: { storeCode: 'ENG' } });
    assert.ok(storeEng, 'Seeded ENG store must exist');
  });

  after(async () => {
    try {
      if (createdGrnId) {
        await prisma.grn.deleteMany({ where: { grnId: createdGrnId } });
      }
      const woIds = [createdWoId, createdWoIdForCancel].filter(Boolean);
      if (woIds.length > 0) {
        await prisma.workOrder.deleteMany({ where: { id: { in: woIds } } });
      }
    } finally {
      if (server) {
        await new Promise((resolve) => server.close(resolve));
      }
      await prisma.$disconnect();
    }
  });

  test('1. Calculation & Currency-in-Words utilities match FRD formulas', () => {
    const itemCalc = calculateWorkOrderItem({
      description: 'Chiller Maintenance',
      qty: 4,
      um: 'Visits',
      rate: 15000,
      discount: 10,
      discountType: '%',
      tax: 18
    });
    assert.strictEqual(itemCalc.discountAmt, 6000);
    assert.strictEqual(itemCalc.taxAmt, 9720);
    assert.strictEqual(itemCalc.netAmt, 63720);

    const grnAmt = calculateGrnItemAmount(
      { qty: 4, rate: 15000, discountAmt: 6000, taxAmt: 9720 },
      2
    );
    assert.strictEqual(grnAmt, 31860);

    const woWords = convertToIndianCurrency(125430.5, 'wo');
    assert.strictEqual(
      woWords,
      'Rupees: One Lakh Twenty Five Thousand Four Hundred Thirty Rupees Paise Fifty Only.'
    );

    const grnWords = convertToIndianCurrency(125430.5, 'grn');
    assert.strictEqual(
      grnWords,
      'Rupees: One Lakh Twenty Five Thousand Four Hundred Thirty And Paise Fifty Only.'
    );

    const fyApr = getISTDateParts(new Date('2026-04-15T10:00:00Z'));
    assert.strictEqual(fyApr.fy, '26-27');
    const fyFeb = getISTDateParts(new Date('2026-02-15T10:00:00Z'));
    assert.strictEqual(fyFeb.fy, '25-26');
  });

  test('2. Masters endpoints enforce site scoping and excludeSiteId=3', async () => {
    const resAll = await fetch(`${baseUrl}/masters/sites?excludeSiteId=3`, {
      headers: { Authorization: `Bearer ${superAdminToken}` }
    });
    assert.strictEqual(resAll.status, 200);
    const bodyAll = await resAll.json();
    assert.ok(bodyAll.success);
    assert.ok(!bodyAll.data.some((s) => s.siteId === 3), 'Site 3 (Columbia Asia) must be excluded');
    assert.ok(bodyAll.data.some((s) => s.siteId === 2), 'Site 2 (Ahmedabad) must be included');

    const resRestr = await fetch(`${baseUrl}/masters/sites`, {
      headers: { Authorization: `Bearer ${restrictedToken}` }
    });
    assert.strictEqual(resRestr.status, 200);
    const bodyRestr = await resRestr.json();
    assert.ok(bodyRestr.data.some((s) => s.siteId === 2));
    assert.ok(!bodyRestr.data.some((s) => s.siteId === 4), 'Restricted user must not see Vadodara site 4');

    const storesRes = await fetch(`${baseUrl}/masters/stores`, {
      headers: { Authorization: `Bearer ${superAdminToken}` }
    });
    assert.strictEqual(storesRes.status, 200);
    const storesBody = await storesRes.json();
    assert.ok(storesBody.data.length >= 11);

    const clausesRes = await fetch(`${baseUrl}/masters/default-clauses`, {
      headers: { Authorization: `Bearer ${superAdminToken}` }
    });
    assert.strictEqual(clausesRes.status, 200);
    const clausesBody = await clausesRes.json();
    assert.ok(clausesBody.data.penalty.includes('2%'));
    assert.ok(clausesBody.data.safetyClause.includes('Work Permit'));
  });

  test('3. Create Work Order validates, enforces site access, uploads files, and computes totals server-side', async () => {
    // 3a. Next number preview
    const nextRes = await fetch(
      `${baseUrl}/work-orders/next-number?siteId=2&storeId=${storeEng.id}&capex=true`,
      { headers: { Authorization: `Bearer ${superAdminToken}` } }
    );
    assert.strictEqual(nextRes.status, 200);
    const nextBody = await nextRes.json();
    assert.match(nextBody.data.workOrderNo, /^ZHHRPL\/AHM\/WO\/\d{2}-\d{2}\/ENG\/\d{3,}C$/);

    // 3b. Restricted user (only siteId=2) attempting siteId=4 gets 403
    const formForbid = new FormData();
    formForbid.append(
      'payload',
      JSON.stringify({
        sub: 'Unauthorized Site Test',
        siteId: 4,
        storeId: storeEng.id,
        vendorCode: 'VTEST1',
        vendorName: 'Test Vendor',
        vendorAddress: 'Ahmedabad',
        items: [{ description: 'Item 1', qty: 1, rate: 100, tax: 18 }]
      })
    );
    const resForbid = await fetch(`${baseUrl}/work-orders`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${restrictedToken}` },
      body: formForbid
    });
    assert.strictEqual(resForbid.status, 403);

    // 3c. Invalid file extension rejected
    const formBadFile = new FormData();
    formBadFile.append('payload', JSON.stringify({
      sub: 'Bad File Test',
      siteId: 2,
      storeId: storeEng.id,
      vendorCode: 'VTEST1',
      vendorName: 'Test Vendor',
      vendorAddress: 'Ahmedabad',
      items: [{ description: 'Item 1', qty: 1, rate: 100, tax: 18 }]
    }));
    formBadFile.append('files', new Blob(['evil'], { type: 'application/x-msdownload' }), 'malware.exe');
    const resBadFile = await fetch(`${baseUrl}/work-orders`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${superAdminToken}` },
      body: formBadFile
    });
    assert.strictEqual(resBadFile.status, 400);

    // 3d. Valid Create WO with attachment
    const form = new FormData();
    form.append(
      'payload',
      JSON.stringify({
        sub: 'Annual Maintenance Contract for HVAC',
        capex: false,
        reference: 'QTN-2026-041',
        refDate: '2026-12-02',
        siteId: 2,
        storeId: storeEng.id,
        vendorCode: 'V10234',
        vendorName: 'ABC Engineering Pvt Ltd',
        vendorAddress: 'Plot 12, GIDC',
        vendorContact: 'Mr. Ramesh Patel',
        vendorPhone: '9876543210',
        city: 'Ahmedabad',
        state: 'Gujarat',
        contactPerson: 'Mr. Suresh (M) 9898012345',
        items: [
          {
            description: 'Quarterly Chiller Maintenance',
            qty: 4,
            um: 'Visits',
            rate: 15000,
            discount: 10,
            discountType: '%',
            tax: 18
          }
        ],
        freight: {
          freightAmt: 1000,
          freightTax: 18,
          freightDescription: 'Site visit conveyance'
        },
        customTerms: [{ code: 'PAY', termCondition: '100% within 30 days of invoice' }]
      })
    );
    form.append('files', new Blob(['%PDF-1.4 test quote'], { type: 'application/pdf' }), 'quote.pdf');

    const createRes = await fetch(`${baseUrl}/work-orders`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${superAdminToken}` },
      body: form
    });
    assert.strictEqual(createRes.status, 201);
    const createBody = await createRes.json();
    assert.ok(createBody.success);
    createdWoId = createBody.data.id;
    woItem1Id = createBody.data.items[0].id;
    createdWoAttachmentId = createBody.data.attachments[0].id;

    // 63720 + (1000 + 180) = 64900
    assert.strictEqual(createBody.data.workOrderAmt, 64900);
    assert.strictEqual(createBody.data.status, 'Pending');
    assert.strictEqual(createBody.data.approvedStatus, 'Pending');
  });

  test('4. Work Order Update, CSV Export, PDF, Term Codes, Docs, and Approve', async () => {
    // 4a. Update Pending WO
    const updateRes = await fetch(`${baseUrl}/work-orders/${createdWoId}`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${superAdminToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        sub: 'Annual Maintenance Contract for HVAC (Updated)',
        vendorCode: 'V10234',
        vendorName: 'ABC Engineering Pvt Ltd',
        vendorAddress: 'Plot 12, GIDC, Phase II',
        items: [
          {
            id: woItem1Id,
            description: 'Quarterly Chiller Maintenance',
            qty: 4,
            um: 'Visits',
            rate: 15000,
            discount: 10,
            discountType: '%',
            tax: 18
          }
        ],
        freight: { freightAmt: 1000, freightTax: 18, freightDescription: 'Conveyance' },
        customTerms: [{ code: 'PAY', termCondition: '100% within 30 days of invoice' }]
      })
    });
    assert.strictEqual(updateRes.status, 200);
    const updateBody = await updateRes.json();
    assert.strictEqual(updateBody.data.sub, 'Annual Maintenance Contract for HVAC (Updated)');

    // 4b. Vendor contact quick-patch
    const vcRes = await fetch(`${baseUrl}/work-orders/${createdWoId}/vendor-contact`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${superAdminToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ vendorPhone: '9999988888' })
    });
    assert.strictEqual(vcRes.status, 200);
    const vcBody = await vcRes.json();
    assert.strictEqual(vcBody.data.vendorPhone, '9999988888');

    // 4c. CSV Export
    const csvRes = await fetch(`${baseUrl}/work-orders/${createdWoId}/export-csv`, {
      headers: { Authorization: `Bearer ${superAdminToken}` }
    });
    assert.strictEqual(csvRes.status, 200);
    const csvText = await csvRes.text();
    assert.ok(csvText.startsWith('Order_No,Description,quantity,Rate'));
    assert.ok(csvText.includes('Quarterly Chiller Maintenance'));

    // 4d. Work Order PDF
    const pdfRes = await fetch(`${baseUrl}/work-orders/${createdWoId}/pdf`, {
      headers: { Authorization: `Bearer ${superAdminToken}` }
    });
    assert.strictEqual(pdfRes.status, 200);
    assert.strictEqual(pdfRes.headers.get('content-type'), 'application/pdf');
    const pdfBuf = Buffer.from(await pdfRes.arrayBuffer());
    assert.strictEqual(pdfBuf.subarray(0, 4).toString('utf-8'), '%PDF');

    // 4e. Term codes autocomplete
    const tcRes = await fetch(`${baseUrl}/terms/codes?q=PAY`, {
      headers: { Authorization: `Bearer ${superAdminToken}` }
    });
    assert.strictEqual(tcRes.status, 200);
    const tcBody = await tcRes.json();
    assert.ok(tcBody.data.some((t) => t.code === 'PAY'));

    // 4f. Work Order Docs scoping (restricted user requesting siteId=4 must get 403)
    const docsRestr = await fetch(`${baseUrl}/work-order-docs?siteId=4`, {
      headers: { Authorization: `Bearer ${restrictedToken}` }
    });
    assert.strictEqual(docsRestr.status, 403);

    // 4g. Approve WO
    const appRes = await fetch(`${baseUrl}/work-orders/${createdWoId}/approve`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${superAdminToken}` }
    });
    assert.strictEqual(appRes.status, 200);
    const appBody = await appRes.json();
    assert.strictEqual(appBody.data.approvedStatus, 'Approved');

    // 4h. Editing Approved WO must return 409
    const editApprovedRes = await fetch(`${baseUrl}/work-orders/${createdWoId}`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${superAdminToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        sub: 'Should Fail',
        vendorCode: 'V10234',
        vendorName: 'ABC Engineering Pvt Ltd',
        vendorAddress: 'Plot 12',
        items: [{ description: 'X', qty: 1, rate: 10, tax: 0 }]
      })
    });
    assert.strictEqual(editApprovedRes.status, 409);
  });

  test('5. GRN Create, Validation, Edit, PDF, Approve, and Cancel Rollback', async () => {
    // 5a. Next GRN number
    const nextRes = await fetch(`${baseUrl}/grns/next-number?workOrderId=${createdWoId}`, {
      headers: { Authorization: `Bearer ${superAdminToken}` }
    });
    assert.strictEqual(nextRes.status, 200);
    const nextBody = await nextRes.json();
    assert.match(nextBody.data.grnNo, /^ZHHRPL\/AHM\/GRN\/\d{2}-\d{2}\/ENG\/\d{3,}$/);

    // 5b. Over-receipt rejected with 400
    const badGrnRes = await fetch(`${baseUrl}/grns`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${superAdminToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        workOrderId: createdWoId,
        invoiceNo: 'INV-TEST-001',
        invoiceDate: '2026-12-02',
        items: [{ itemId: woItem1Id, receivedQty: 5 }]
      })
    });
    assert.strictEqual(badGrnRes.status, 400);
    const badGrnBody = await badGrnRes.json();
    assert.strictEqual(badGrnBody.errors[0].field, 'items[0].receivedQty');

    // 5c. Partial GRN receipt (2 of 4) with attachment
    const grnForm = new FormData();
    grnForm.append(
      'payload',
      JSON.stringify({
        workOrderId: createdWoId,
        invoiceNo: 'INV-TEST-001',
        invoiceDate: '2026-12-02',
        items: [{ itemId: woItem1Id, receivedQty: 2 }],
        freight: { freightAmt: 500, freightTax: 18, freightDescription: 'Partial freight' }
      })
    );
    grnForm.append('files', new Blob(['%PDF-1.4 invoice'], { type: 'application/pdf' }), 'invoice.pdf');

    const createGrnRes = await fetch(`${baseUrl}/grns`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${superAdminToken}` },
      body: grnForm
    });
    assert.strictEqual(createGrnRes.status, 201);
    const createGrnBody = await createGrnRes.json();
    createdGrnId = createGrnBody.data.grnId;
    createdGrnAttachmentId = createGrnBody.data.attachments[0].id;
    // 31860 + (500 + 90) = 32450
    assert.strictEqual(createGrnBody.data.netGrnAmt, 32450);
    assert.strictEqual(createGrnBody.data.workOrder.status, 'Partially Close');

    // 5d. Duplicate invoice check
    const dupRes = await fetch(`${baseUrl}/grns/check-invoice?invoiceNo=INV-TEST-001&vendorCode=V10234`, {
      headers: { Authorization: `Bearer ${superAdminToken}` }
    });
    assert.strictEqual(dupRes.status, 200);
    const dupBody = await dupRes.json();
    assert.strictEqual(dupBody.data.exists, true);

    // 5e. Edit Pending GRN to full qty (4 of 4) -> WO becomes Closed
    const editGrnRes = await fetch(`${baseUrl}/grns/${createdGrnId}`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${superAdminToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        items: [{ itemId: woItem1Id, receivedQty: 4 }],
        freight: { freightAmt: 500, freightTax: 18, freightDescription: 'Partial freight' }
      })
    });
    assert.strictEqual(editGrnRes.status, 200);
    const editGrnBody = await editGrnRes.json();
    assert.strictEqual(editGrnBody.data.netGrnAmt, 64310); // 63720 + 590
    assert.strictEqual(editGrnBody.data.workOrder.status, 'Closed');

    // 5f. GRN PDF
    const grnPdfRes = await fetch(`${baseUrl}/grns/${createdGrnId}/pdf`, {
      headers: { Authorization: `Bearer ${superAdminToken}` }
    });
    assert.strictEqual(grnPdfRes.status, 200);
    assert.strictEqual(grnPdfRes.headers.get('content-type'), 'application/pdf');
    const grnPdfBuf = Buffer.from(await grnPdfRes.arrayBuffer());
    assert.strictEqual(grnPdfBuf.subarray(0, 4).toString('utf-8'), '%PDF');

    // 5g. Approve GRN
    const appGrnRes = await fetch(`${baseUrl}/grns/${createdGrnId}/approve`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${superAdminToken}` }
    });
    assert.strictEqual(appGrnRes.status, 200);
    const appGrnBody = await appGrnRes.json();
    assert.strictEqual(appGrnBody.data.status, 'Approved');

    // 5h. Non-privileged user cannot cancel Approved GRN (403)
    // Even if assigned to site 2, canCancelApproved is false; here site is 2 so also 403.
    const cancelForbidRes = await fetch(`${baseUrl}/grns/${createdGrnId}/cancel`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${restrictedToken}` }
    });
    assert.strictEqual(cancelForbidRes.status, 403);

    // 5i. SUPER_ADMIN cancels Approved GRN -> rolls back receivedQty & reverts WO status to Pending
    const cancelGrnRes = await fetch(`${baseUrl}/grns/${createdGrnId}/cancel`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${superAdminToken}` }
    });
    assert.strictEqual(cancelGrnRes.status, 200);
    const cancelGrnBody = await cancelGrnRes.json();
    assert.strictEqual(cancelGrnBody.data.status, 'Cancel');
    assert.strictEqual(cancelGrnBody.data.workOrder.status, 'Pending');
    assert.strictEqual(cancelGrnBody.data.workOrder.items[0].receivedQty, 0);

    // 5j. Delete GRN & WO attachments
    const delGrnDocRes = await fetch(`${baseUrl}/grn-docs/${createdGrnAttachmentId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${superAdminToken}` }
    });
    assert.strictEqual(delGrnDocRes.status, 200);

    const delWoDocRes = await fetch(`${baseUrl}/work-order-docs/${createdWoAttachmentId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${superAdminToken}` }
    });
    assert.strictEqual(delWoDocRes.status, 200);

    // 5k. GRN list search matches site name/code
    const grnSearchSiteRes = await fetch(`${baseUrl}/grns?search=Ahmedabad`, {
      headers: { Authorization: `Bearer ${superAdminToken}` }
    });
    assert.strictEqual(grnSearchSiteRes.status, 200);
    const grnSearchSiteBody = await grnSearchSiteRes.json();
    assert.ok(
      grnSearchSiteBody.data.some((g) => g.grnId === createdGrnId),
      'GRN list search by site name should return matching GRNs'
    );

    const grnSearchMissRes = await fetch(`${baseUrl}/grns?search=NonExistentSiteXYZ`, {
      headers: { Authorization: `Bearer ${superAdminToken}` }
    });
    assert.strictEqual(grnSearchMissRes.status, 200);
    const grnSearchMissBody = await grnSearchMissRes.json();
    assert.ok(!grnSearchMissBody.data.some((g) => g.grnId === createdGrnId));
  });

  test('6. Reports & Cancel Work Order', async () => {
    const rptAwo = await fetch(`${baseUrl}/reports?type=awo`, {
      headers: { Authorization: `Bearer ${superAdminToken}` }
    });
    assert.strictEqual(rptAwo.status, 200);
    const rptAwoBody = await rptAwo.json();
    if (rptAwoBody.data.length > 0) {
      const firstRow = rptAwoBody.data[0];
      assert.ok('sub' in firstRow, 'AWO report row must include sub (Subject)');
      assert.ok('reference' in firstRow, 'AWO report row must include reference');
      assert.ok('refDate' in firstRow, 'AWO report row must include refDate');
      assert.ok('createdBy' in firstRow, 'AWO report row must include createdBy');
    }

    const rptExport = await fetch(`${baseUrl}/reports/export?type=grn`, {
      headers: { Authorization: `Bearer ${superAdminToken}` }
    });
    assert.strictEqual(rptExport.status, 200);
    assert.match(rptExport.headers.get('content-type'), /spreadsheetml/);

    // Create a second WO and cancel it
    const resCreate = await fetch(`${baseUrl}/work-orders`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${superAdminToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        sub: 'Cancel Test WO',
        siteId: 2,
        storeId: storeEng.id,
        vendorCode: 'V10234',
        vendorName: 'ABC Engineering Pvt Ltd',
        vendorAddress: 'Plot 12, GIDC',
        items: [{ description: 'Item', qty: 1, rate: 500, tax: 0 }]
      })
    });
    assert.strictEqual(resCreate.status, 201);
    const wo2 = (await resCreate.json()).data;
    createdWoIdForCancel = wo2.id;

    const cancelWoRes = await fetch(`${baseUrl}/work-orders/${createdWoIdForCancel}/cancel`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${superAdminToken}` }
    });
    assert.strictEqual(cancelWoRes.status, 200);
    const cancelWoBody = await cancelWoRes.json();
    assert.strictEqual(cancelWoBody.data.status, 'Cancel');
    assert.strictEqual(cancelWoBody.data.approvedStatus, 'Cancel');
  });

  test('7. HINAI PO detail/PDF validation and PDF stream rendering', async () => {
    const missingDetailRes = await fetch(`${baseUrl}/hinai/pos/detail`, {
      headers: { Authorization: `Bearer ${superAdminToken}` }
    });
    assert.strictEqual(missingDetailRes.status, 400);

    const missingPdfRes = await fetch(`${baseUrl}/hinai/pos/pdf`, {
      headers: { Authorization: `Bearer ${superAdminToken}` }
    });
    assert.strictEqual(missingPdfRes.status, 400);

    const chunks = [];
    const headers = {};
    const mockRes = new Writable({
      write(chunk, _encoding, cb) {
        chunks.push(Buffer.from(chunk));
        cb();
      }
    });
    mockRes.setHeader = (k, v) => {
      headers[String(k).toLowerCase()] = v;
    };

    await new Promise((resolve, reject) => {
      mockRes.on('finish', resolve);
      mockRes.on('error', reject);
      streamHinaiPoPdf(
        {
          poNumber: 'PO-1001-ZANVM-009557',
          poDate: '2026-12-02',
          vendorName: 'ABC Medical Supplies',
          storeName: 'Central Store',
          orgstructid: '2567859',
          createdBy: 'hinai_user',
          approvalStatus: 'Approved',
          documentStatus: 'Pending',
          remarks: 'Urgent hospital supply',
          totalAmount: 11800,
          lineItems: [
            {
              itemCode: 'ITM001',
              itemDescription: 'Surgical Gloves',
              uom: 'BOX',
              orderedQty: 10,
              rate: 1000,
              taxAmount: 1800,
              netAmount: 11800
            }
          ]
        },
        superAdmin,
        mockRes
      );
    });

    const pdfBuf = Buffer.concat(chunks);
    assert.strictEqual(headers['content-type'], 'application/pdf');
    assert.strictEqual(pdfBuf.subarray(0, 4).toString('utf-8'), '%PDF');
  });
});
