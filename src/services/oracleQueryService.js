import oracledb from 'oracledb';
import dotenv from 'dotenv';

dotenv.config();

// Default Oracle connection details from legacy hinaiconn.php
const ORACLE_CONFIG = {
  user: process.env.ORACLE_USER || 'zylivero',
  password: process.env.ORACLE_PASSWORD || 'ZyliveRO',
  connectString: process.env.ORACLE_CONNECT_STRING || '20.193.154.239:17001/zyhisdb1'
};

const POOL_ALIAS = 'zyhis_pool';
let poolInitialized = false;

// In-memory cache for vendor list to ensure blazing fast dropdown rendering
let vendorsCache = {
  data: [],
  timestamp: 0,
  ttl: 10 * 60 * 1000 // 10 minutes cache
};

/**
 * Initialize Oracle Connection Pool (Thin Mode - pure JS, no instant client required)
 */
export const initOraclePool = async () => {
  if (poolInitialized) return;
  try {
    await oracledb.createPool({
      ...ORACLE_CONFIG,
      poolAlias: POOL_ALIAS,
      poolMin: 1,
      poolMax: 10,
      poolIncrement: 1,
      poolTimeout: 60
    });
    poolInitialized = true;
    console.log('[Oracle Pool] Connection pool initialized successfully (Thin Mode)');
  } catch (err) {
    if (err.message && err.message.includes('ORA-')) {
      console.warn('[Oracle Pool] Warning initializing pool:', err.message);
    } else {
      console.warn('[Oracle Pool] Failed to initialize pool, will use direct connection fallback:', err.message);
    }
  }
};

/**
 * Get an active Oracle connection from pool or direct fallback
 */
export const getOracleConnection = async () => {
  try {
    if (!poolInitialized) {
      await initOraclePool();
    }
    if (poolInitialized) {
      return await oracledb.getConnection(POOL_ALIAS);
    }
  } catch (poolErr) {
    console.warn('[Oracle Pool] Pool getConnection error, attempting direct connection:', poolErr.message);
  }

  // Fallback to direct connection
  return await oracledb.getConnection(ORACLE_CONFIG);
};

/**
 * Generic Oracle query executor
 * @param {string} sql - SQL statement
 * @param {object|array} binds - Parameter bindings
 * @param {object} options - Execution options
 */
export const executeOracleQuery = async (sql, binds = {}, options = {}) => {
  let conn;
  try {
    conn = await getOracleConnection();
    const result = await conn.execute(sql, binds, {
      outFormat: oracledb.OUT_FORMAT_OBJECT,
      autoCommit: false,
      ...options
    });
    return result.rows || [];
  } catch (err) {
    console.error('[Oracle Query Error]:', err.message, '\nSQL:', sql);
    throw err;
  } finally {
    if (conn) {
      try {
        await conn.close();
      } catch (closeErr) {
        console.error('[Oracle Close Error]:', closeErr.message);
      }
    }
  }
};

/**
 * Oracle Vendor Query: Fetch single vendor details by VENDORCODE
 * Matches legacy ajax.php logic from http://localhost:9090/workorder/ajax.php
 * @param {string} vendorCode - e.g. 'PAYABLES-A000002'
 */
export const getOracleVendorByCode = async (vendorCode) => {
  if (!vendorCode || !vendorCode.trim()) {
    return null;
  }

  const cleanCode = vendorCode.trim();

  const sql = `
    SELECT 
      v.vendorcode,
      v.vendorname,
      cd.address,
      cm.city_name,
      st.state_name,
      cn.description AS country,
      cd.zip,
      cd.phone1,
      cd.phone2,
      cd.mobile1,
      p.prefix || ' ' || cd.firstname || '' || cd.lastname AS vendorcontact,
      CASE
        WHEN v.isactive = 1 THEN 'Active'
        ELSE 'Inactive'
      END AS status
    FROM vendor v
    LEFT JOIN vendor_contact_map vm ON vm.vendor_vendorid = v.vendorid
    LEFT JOIN contactdetails cd ON cd.id = vm.vendorcontact_id
    LEFT JOIN prefix_master p ON p.id = cd.prefix
    LEFT JOIN citymaster cm ON cm.city_id = cd.citycode
    LEFT JOIN state st ON st.state_id = cd.statecode
    LEFT JOIN country cn ON cn.id = cd.countrycode
    LEFT JOIN hisuser h ON h.id = v.createdby 
    WHERE cd.contacttype = 3 AND v.vendorcode = :vcode
    ORDER BY 1, 7
  `;

  try {
    const rows = await executeOracleQuery(sql, { vcode: cleanCode }, { maxRows: 1 });
    if (rows && rows.length > 0) {
      const r = rows[0];
      return {
        vendorcode: r.VENDORCODE || cleanCode,
        vendorname: r.VENDORNAME || '',
        vendoraddress: r.ADDRESS || '',
        vendorcontact: (r.VENDORCONTACT || '').trim(),
        vendorphone: r.PHONE1 || r.PHONE2 || r.MOBILE1 || '',
        city: r.CITY_NAME || '',
        state: r.STATE_NAME || '',
        country: r.COUNTRY || '',
        zip: r.ZIP || '',
        status: r.STATUS || 'Active',
        source: 'oracle'
      };
    }
  } catch (err) {
    console.error(`[getOracleVendorByCode] Oracle query failed for ${cleanCode}:`, err.message);
  }

  return null;
};

/**
 * Oracle Vendor Query: Fetch list of vendors for dropdown
 * Exact query from D:\wamp64\www\workorder\work_order_getpass_form.php
 * @param {object} options - { search, limit, forceRefresh }
 */
export const getOracleVendorsList = async ({ search = '', limit = null, forceRefresh = false } = {}) => {
  const now = Date.now();

  // If cache is valid and not forced to refresh, use cached list
  if (!forceRefresh && vendorsCache.data.length > 0 && (now - vendorsCache.timestamp < vendorsCache.ttl)) {
    let result = vendorsCache.data;
    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      result = result.filter(v => 
        (v.vendorname && v.vendorname.toLowerCase().includes(q)) ||
        (v.vendorcode && v.vendorcode.toLowerCase().includes(q)) ||
        (v.city && v.city.toLowerCase().includes(q))
      );
    }
    if (limit && Number(limit) > 0) {
      result = result.slice(0, Number(limit));
    }
    return result;
  }

  // Exact query from D:\wamp64\www\workorder\work_order_getpass_form.php
  const sql = `
    SELECT 
      v.vendorcode,
      v.vendorname,
      cd.address,
      cm.city_name,
      st.state_name,
      cn.description AS country,
      cd.zip,
      cd.phone1,
      cd.phone2,
      cd.mobile1,
      CASE
        WHEN v.isactive = 1 THEN 'Active'
        ELSE 'Inactive'
      END AS status
    FROM vendor v
    LEFT JOIN vendor_contact_map vm ON vm.vendor_vendorid = v.vendorid
    LEFT JOIN contactdetails cd ON cd.id = vm.vendorcontact_id
    LEFT JOIN prefix_master p ON p.id = cd.prefix
    LEFT JOIN citymaster cm ON cm.city_id = cd.citycode
    LEFT JOIN state st ON st.state_id = cd.statecode
    LEFT JOIN country cn ON cn.id = cd.countrycode
    LEFT JOIN hisuser h ON h.id = v.createdby 
    WHERE cd.contacttype = 3 
    ORDER BY 1, 7
  `;

  try {
    console.log('[Oracle Query Service] Fetching vendor master from Oracle HIS DB...');
    const rows = await executeOracleQuery(sql, {}, { maxRows: 6000 });
    
    const formatted = rows.map(r => ({
      vendorcode: r.VENDORCODE,
      vendorname: r.VENDORNAME,
      vendoraddress: r.ADDRESS || '',
      vendorcontact: '',
      vendorphone: r.PHONE1 || r.PHONE2 || r.MOBILE1 || '',
      city: r.CITY_NAME || '',
      state: r.STATE_NAME || '',
      country: r.COUNTRY || '',
      zip: r.ZIP || '',
      status: r.STATUS || 'Active',
      source: 'oracle'
    }));

    // Cache the full list
    vendorsCache = {
      data: formatted,
      timestamp: Date.now(),
      ttl: 10 * 60 * 1000 // 10 minutes
    };
    console.log(`[Oracle Query Service] Successfully loaded & cached ${formatted.length} vendors from Oracle.`);

    let result = formatted;
    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      result = result.filter(v => 
        (v.vendorname && v.vendorname.toLowerCase().includes(q)) ||
        (v.vendorcode && v.vendorcode.toLowerCase().includes(q)) ||
        (v.city && v.city.toLowerCase().includes(q))
      );
    }
    if (limit && Number(limit) > 0) {
      result = result.slice(0, Number(limit));
    }
    return result;
  } catch (err) {
    console.error('[getOracleVendorsList] Oracle vendor list query error:', err.message);
    // If query failed but stale cache exists, return stale cache
    if (vendorsCache.data.length > 0) {
      console.warn('[getOracleVendorsList] Returning stale cache due to Oracle query error');
      return vendorsCache.data;
    }
    throw err;
  }
};

/**
 * Build the SQL query for Oracle HIS Purchase Order details
 * @param {boolean} hasOrgStruct - Whether to include st.orgstructid filter
 * @param {boolean} isLike - Whether to use LIKE search for partial PO number
 */
const getPoDetailSql = (hasOrgStruct = false, isLike = false) => `
SELECT
    st.orgstructid,
    st.id AS store_id,

    ROW_NUMBER() OVER (
        ORDER BY po.createddatetime
    ) AS rn,

    st.description AS storedesc,
    po.docnumber AS pono,
    h.username,
    po.docdate AS podate,
    po.createddatetime,
    po.remarks,

    CASE
        WHEN po.approvalstatus = '0' THEN 'Not Sent'
        WHEN po.approvalstatus = '1' THEN 'Pending'
        WHEN po.approvalstatus = '2' THEN 'Approved'
        WHEN po.approvalstatus = '3' THEN 'Reject'
    END AS approval_status,

    CASE
        WHEN po.documentstatus = '1' THEN 'Pending'
        WHEN po.documentstatus = '2' THEN 'Closed'
        WHEN po.documentstatus = '5' THEN 'Partially Closed'
        WHEN po.documentstatus = '4' THEN 'Cancelled'
    END AS document_status,

    i.code AS itemcode,
    i.description AS item,
    i.name AS name,
    it.description AS itemcategory,
    itp.description AS parentcategory,
    i.hsn_no,
    u.name AS uom,
    v.vendorname AS vendorname,

    poli.quantity AS orderedqty,
    poli.shortcloseqty,
    poli.itemrate AS rate,
    poli.netamount AS netamount,

    SUM(
        NVL(grnli.recievedquantity, 0) +
        NVL(mrnli.receivedqty, 0) +
        NVL(mrnli.excessqty, 0) +
        NVL(prnli.quantity, 0)
    ) AS receivedqty,

    SUM(
        NVL(grnli.quantity, 0) +
        NVL(mrnli.receivedqty, 0) +
        NVL(mrnli.excessqty, 0) +
        NVL(prnli.quantity, 0)
    ) AS acceptedqty,

    po.approvalstatus,
    po.documentstatus AS postatus,

    grn.grnno AS grn_no,
    grn.gateentryno,
    grn.gateentrydate,
    grn.beneficiaryname AS grn_supplier,

    TO_CHAR(
        grn.grndate,
        'DD-MM-YYYY HH24:MI:SS'
    ) AS receiving_time,

    TO_CHAR(grn.grndate, 'YYYY/MM') AS receiving_month,

    grn.invoiceno AS invoice_no,

    grnli.quantity AS received_qty,
    grnli.itemrate AS item_rate,
    grnli.batchcode AS batch_code,
    grnli.expirydate AS expiry_date,
    grnli.mrp_amount,
    grnli.discountamount AS discount,
    grnli.taxamount AS taxamount,

    NVL((
        SELECT SUM(grntd.taxamount)
        FROM goodsreceiptnotetaxdetail grntd
        INNER JOIN simpleprofiledata spd
            ON spd.id = grntd.taxcomponent
        WHERE grntd.goodsreceiptnotetaxdetailid =
              grnli.docdetailid
          AND spd.profilecode = 'CGST'
    ), 0) AS cgst_amount,

    NVL((
        SELECT SUM(grntd.taxamount)
        FROM goodsreceiptnotetaxdetail grntd
        INNER JOIN simpleprofiledata spd
            ON spd.id = grntd.taxcomponent
        WHERE grntd.goodsreceiptnotetaxdetailid =
              grnli.docdetailid
          AND spd.profilecode = 'SGST'
    ), 0) AS sgst_amount,

    NVL((
        SELECT SUM(grntd.taxamount)
        FROM goodsreceiptnotetaxdetail grntd
        INNER JOIN simpleprofiledata spd
            ON spd.id = grntd.taxcomponent
        WHERE grntd.goodsreceiptnotetaxdetailid =
              grnli.docdetailid
          AND spd.profilecode = 'UGST'
    ), 0) AS ugst_amount,

    NVL((
        SELECT SUM(grntd.taxamount)
        FROM goodsreceiptnotetaxdetail grntd
        INNER JOIN simpleprofiledata spd
            ON spd.id = grntd.taxcomponent
        WHERE grntd.goodsreceiptnotetaxdetailid =
              grnli.docdetailid
          AND spd.profilecode = 'IGST'
    ), 0) AS igst_amount,

    NVL((
        SELECT SUM(grntd.taxamount)
        FROM goodsreceiptnotetaxdetail grntd
        INNER JOIN simpleprofiledata spd
            ON spd.id = grntd.taxcomponent
        WHERE grntd.goodsreceiptnotetaxdetailid =
              grnli.docdetailid
          AND spd.profilecode NOT IN (
              'CGST', 'SGST', 'UGST', 'IGST'
          )
    ), 0) AS other_tax_amount,

    grnli.additionalinfo

FROM purchaseorder po

INNER JOIN purchaseorderlineitem poli
    ON poli.docid = po.docid

INNER JOIN vendor v
    ON v.vendorid = po.vendor

INNER JOIN item i
    ON i.id = poli.item

INNER JOIN store st
    ON st.id = po.store

INNER JOIN uom u
    ON u.id = poli.uom

INNER JOIN itemcategory ic
    ON ic.id = i.itemcategory

LEFT JOIN itemcategory ic1
    ON ic1.id = ic.parentid

LEFT JOIN srcdoctrail src
    ON src.srcdocid = po.docid
   AND src.srcdoctypenum = po.doctypenum

LEFT JOIN hisuser h
    ON h.id = po.createdby

LEFT JOIN currency c
    ON c.currencycode = poli.currencycode

LEFT JOIN srcdoctraillines srcli
    ON srcli.srcdoclineid = poli.id
   AND srcli.srcdoctrailid = src.id

LEFT JOIN destdoctraillines dstli
    ON dstli.srcdoctraillineid = srcli.id

LEFT JOIN goodsreceiptnote grn
    ON grn.docid = dstli.destdocid
   AND grn.doctypenum = dstli.destdoctypenum

LEFT JOIN goodsreceiptnotelineitem grnli
    ON grnli.goodsreceiptnotelineitemid = grn.docid
   AND grnli.docdetailid = dstli.destdoclineid

LEFT JOIN itemcategory it
    ON it.id = i.itemcategory

LEFT JOIN itemcategory itp
    ON itp.id = it.parentid

LEFT JOIN materialreceiptnote mrn
    ON mrn.id = dstli.destdocid
   AND mrn.doctypenum = dstli.destdoctypenum

LEFT JOIN materialreceiptnoteitem mrnli
    ON mrnli.mrrid = mrn.id
   AND mrnli.id = dstli.destdoclineid

LEFT JOIN purchasereceipt prn
    ON prn.docid = dstli.destdocid
   AND prn.doctypenum = dstli.destdoctypenum

LEFT JOIN purchasereceiptlineitem prnli
    ON prnli.purchasereceiptlineitemid = prn.docid
   AND prnli.id = dstli.destdoclineid

WHERE po.doctypenum IN (220401, 220402)
  ${hasOrgStruct ? 'AND st.orgstructid = :orgstructid' : ''}
  ${isLike ? 'AND UPPER(po.docnumber) LIKE UPPER(:ponoLike)' : 'AND UPPER(po.docnumber) = UPPER(:pono)'}

GROUP BY
    st.orgstructid,
    st.id,
    po.createdby,
    h.username,
    po.remarks,
    po.advreqremarks,
    po.createddatetime,
    st.description,
    po.docid,
    po.doctypenum,
    po.docnumber,
    po.docdate,
    po.approvalstatus,
    po.documentstatus,
    i.code,
    i.description,
    i.name,
    it.description,
    itp.description,
    i.hsn_no,
    u.name,
    v.vendorname,
    poli.id,
    poli.quantity,
    poli.shortcloseqty,
    poli.itemrate,
    poli.netamount,
    grn.grnno,
    grn.beneficiaryname,
    grn.grndate,
    grn.invoiceno,
    grnli.quantity,
    grnli.itemrate,
    grnli.batchcode,
    grnli.expirydate,
    grnli.mrp_amount,
    grnli.discountamount,
    grnli.taxamount,
    grnli.additionalinfo,
    grnli.docdetailid,
    grn.gateentryno,
    grn.gateentrydate

ORDER BY
    po.createddatetime,
    po.docnumber,
    i.code
`;

/**
 * Oracle PO Query: Fetch Purchase Order details and items by PO Number from Oracle HIS DB
 * @param {string} poNumber - PO Number, e.g. 'PO-1001-ZANVM-009557'
 * @param {string|number|null} orgstructid - Optional organization/site structure ID, e.g. '5866265'
 */
export const getOraclePoDetails = async (poNumber, orgstructid = null) => {
  if (!poNumber || !poNumber.trim()) {
    return null;
  }

  const cleanPoNo = poNumber.trim();
  let rows = [];

  try {
    // 1. Try exact match with orgstructid if provided
    if (orgstructid) {
      const sqlWithOrg = getPoDetailSql(true, false);
      rows = await executeOracleQuery(sqlWithOrg, {
        pono: cleanPoNo,
        orgstructid: String(orgstructid)
      });
    }

    // 2. If no rows found (or orgstructid wasn't provided), try exact match across all sites
    if (!rows || rows.length === 0) {
      const sqlWithoutOrg = getPoDetailSql(false, false);
      rows = await executeOracleQuery(sqlWithoutOrg, { pono: cleanPoNo });
    }

    // 3. If still no rows found and cleanPoNo is at least 4 characters, try partial suffix match
    if ((!rows || rows.length === 0) && cleanPoNo.length >= 4) {
      const sqlLike = getPoDetailSql(false, true);
      const rowsPartial = await executeOracleQuery(sqlLike, { ponoLike: `%${cleanPoNo}` });
      if (rowsPartial && rowsPartial.length > 0) {
        // Group by PONO and select rows for the first/best matched PO
        const targetPoNo = rowsPartial[0].PONO;
        rows = rowsPartial.filter(r => r.PONO === targetPoNo);
      }
    }

    if (!rows || rows.length === 0) {
      return null;
    }

    const firstRow = rows[0];
    const poDateFormatted = firstRow.PODATE
      ? (firstRow.PODATE instanceof Date ? firstRow.PODATE.toISOString().split('T')[0] : String(firstRow.PODATE).split('T')[0])
      : '';

    // Collect distinct line items and compute totals
    const lineItems = rows.map((r, idx) => ({
      srNo: idx + 1,
      rn: r.RN,
      itemCode: r.ITEMCODE || '',
      itemName: r.NAME || r.ITEM || '',
      itemDescription: r.ITEM || '',
      itemCategory: r.ITEMCATEGORY || '',
      parentCategory: r.PARENTCATEGORY || '',
      hsnNo: r.HSN_NO || '',
      uom: r.UOM || 'NOS',
      uomName: r.UOM || 'NOS',
      uomCode: r.UOM || 'NOS',
      orderedQty: Number(r.ORDEREDQTY) || 0,
      quantity: Number(r.ORDEREDQTY) || 0,
      shortCloseQty: Number(r.SHORTCLOSEQTY) || 0,
      rate: Number(r.RATE) || 0,
      netAmount: Number(r.NETAMOUNT) || 0,
      receivedQty: Number(r.RECEIVEDQTY) || 0,
      acceptedQty: Number(r.ACCEPTEDQTY) || 0,
      approvalStatus: r.APPROVAL_STATUS || '',
      postatus: r.POSTATUS,
      grnNo: r.GRN_NO || '',
      gateEntryNo: r.GATEENTRYNO || '',
      gateEntryDate: r.GATEENTRYDATE || null,
      grnSupplier: r.GRN_SUPPLIER || '',
      receivingTime: r.RECEIVING_TIME || '',
      receivingMonth: r.RECEIVING_MONTH || '',
      invoiceNo: r.INVOICE_NO || '',
      grnReceivedQty: Number(r.RECEIVED_QTY) || 0,
      itemRate: Number(r.ITEM_RATE) || 0,
      batchCode: r.BATCH_CODE || '',
      expiryDate: r.EXPIRY_DATE || null,
      mrpAmount: Number(r.MRP_AMOUNT) || 0,
      discount: Number(r.DISCOUNT) || 0,
      taxAmount: Number(r.TAXAMOUNT) || 0,
      cgstAmount: Number(r.CGST_AMOUNT) || 0,
      sgstAmount: Number(r.SGST_AMOUNT) || 0,
      ugstAmount: Number(r.UGST_AMOUNT) || 0,
      igstAmount: Number(r.IGST_AMOUNT) || 0,
      otherTaxAmount: Number(r.OTHER_TAX_AMOUNT) || 0,
      additionalInfo: r.ADDITIONALINFO || ''
    }));

    const totalOrderedQty = lineItems.reduce((acc, item) => acc + (item.orderedQty || 0), 0);
    const totalAmount = parseFloat(lineItems.reduce((acc, item) => acc + (item.netAmount || 0), 0).toFixed(2));
    const foundInvoiceRow = rows.find(r => (r.INVOICE_NO && String(r.INVOICE_NO).trim()) || (r.invoice_no && String(r.invoice_no).trim()));
    const firstInvoiceNo = foundInvoiceRow ? String(foundInvoiceRow.INVOICE_NO || foundInvoiceRow.invoice_no).trim() : '';

    return {
      poNumber: firstRow.PONO,
      poNo: firstRow.PONO,
      orderNo: firstRow.PONO,
      documentDate: poDateFormatted,
      poDate: poDateFormatted,
      orderDate: poDateFormatted,
      vendorName: firstRow.VENDORNAME || '',
      supplierVendor: firstRow.VENDORNAME || '',
      storeId: firstRow.STORE_ID,
      storeName: firstRow.STOREDESC || '',
      storedesc: firstRow.STOREDESC || '',
      branchName: firstRow.STOREDESC || '',
      orgstructid: firstRow.ORGSTRUCTID,
      createdBy: firstRow.USERNAME || '',
      username: firstRow.USERNAME || '',
      remarks: firstRow.REMARKS || '',
      approvalStatus: firstRow.APPROVAL_STATUS || '',
      approvalStatusCode: firstRow.APPROVALSTATUS,
      documentStatus: firstRow.DOCUMENT_STATUS || '',
      documentStatusCode: firstRow.POSTATUS,
      invoiceNo: firstInvoiceNo,
      invoice_no: firstInvoiceNo,
      totalItems: lineItems.length,
      totalItem: lineItems.length,
      quantity: totalOrderedQty,
      orderedQuantity: totalOrderedQty,

      amount: totalAmount,
      totalAmount: totalAmount,
      lineItems: lineItems,
      items: lineItems,
      source: 'oracle'
    };
  } catch (err) {
    console.error(`[getOraclePoDetails] Oracle query error for PO ${cleanPoNo}:`, err.message);
    throw err;
  }
};

/**
 * Oracle Stock Issue Query: Fetch approved Stock Issue details by docnum (ISIS number)
 * Used for Material Gate Pass Inter-Branch Transfer flow
 * @param {string} docNum - Stock Issue Number (e.g. 'ISIS-100026005629')
 */
export const getOracleStockIssueByDocNum = async (docNum) => {
  if (!docNum || !String(docNum).trim()) {
    return { notFound: true, message: 'Stock Issue Number is required' };
  }

  const cleanDocNum = String(docNum).trim().toUpperCase();

  const sql = `
    SELECT si.docnum,
           si.docdate,
           si.branch AS request_site_id,
           si.destbranch AS recevied_site_id,
           o.name AS request_site_name,
           rec_o.name AS recevied_site_name,
           s.name AS Issue_Store,
           sr.name AS Requesting_Store,
           i.code,
           sil.batchcode as batchcode,
           i.name,
           sil.quantity,
           uom.name as uom_name
      FROM stockissueitem sil
      LEFT JOIN stockissue si ON si.docid = sil.stkissid
      LEFT JOIN item i ON i.id = sil.itemid
      LEFT JOIN store s ON s.id = si.storeid
      LEFT JOIN store sr ON sr.id = si.destinationstore
      LEFT JOIN orgstructure o ON o.id = si.branch
      LEFT JOIN orgstructure rec_o ON rec_o.id = si.destbranch
      LEFT JOIN uom uom ON uom.id = sil.uom
     WHERE si.approvalstatus = 2
       AND UPPER(si.docnum) = :docnum
     ORDER BY si.docdate, si.docnum
  `;

  try {
    const rows = await executeOracleQuery(sql, { docnum: cleanDocNum });

    if (!rows || rows.length === 0) {
      // Check if docnum exists in stockissue table with another approval status
      const checkSql = `
        SELECT si.docnum, si.approvalstatus
          FROM stockissue si
         WHERE UPPER(si.docnum) = :docnum
      `;
      const checkRows = await executeOracleQuery(checkSql, { docnum: cleanDocNum }, { maxRows: 1 });
      if (checkRows && checkRows.length > 0) {
        const rawStatus = checkRows[0].APPROVALSTATUS;
        let statusText = 'Not Approved';
        if (Number(rawStatus) === 0) statusText = 'Draft / Not Sent';
        else if (Number(rawStatus) === 1) statusText = 'Pending Approval';
        else if (Number(rawStatus) === 3) statusText = 'Rejected';

        return {
          notApproved: true,
          docnum: checkRows[0].DOCNUM || cleanDocNum,
          approvalStatus: rawStatus,
          message: `Stock Issue "${cleanDocNum}" exists but is not approved (Status: ${statusText}). Only approved Stock Issues (approval status 2) can be used.`
        };
      }

      return {
        notFound: true,
        docnum: cleanDocNum,
        message: `Stock Issue Number "${cleanDocNum}" not found in HIS.`
      };
    }

    const first = rows[0];
    const docDateFormatted = first.DOCDATE
      ? (first.DOCDATE instanceof Date ? first.DOCDATE.toISOString().split('T')[0] : String(first.DOCDATE).split('T')[0])
      : '';

    const items = rows.map((r, idx) => ({
      srNo: idx + 1,
      itemCode: r.CODE || '',
      name: r.NAME || '',
      description: r.NAME || '',
      batchcode: r.BATCHCODE || '',
      bNo: r.BATCHCODE || '',
      quantity: Number(r.QUANTITY) || 0,
      qty: Number(r.QUANTITY) || 0,
      uom_name: r.UOM_NAME || 'Nos',
      uomName: r.UOM_NAME || 'Nos',
      pkg: r.UOM_NAME || 'Nos',
      remarks: ''
    }));

    return {
      success: true,
      docnum: first.DOCNUM,
      docNum: first.DOCNUM,
      docdate: docDateFormatted,
      docDate: docDateFormatted,
      request_site_id: first.REQUEST_SITE_ID,
      requestSiteId: first.REQUEST_SITE_ID,
      recevied_site_id: first.RECEVIED_SITE_ID,
      receivedSiteId: first.RECEVIED_SITE_ID,
      request_site_name: first.REQUEST_SITE_NAME || '',
      requestSiteName: first.REQUEST_SITE_NAME || '',
      recevied_site_name: first.RECEVIED_SITE_NAME || '',
      receivedSiteName: first.RECEVIED_SITE_NAME || '',
      issue_store: first.ISSUE_STORE || '',
      issueStore: first.ISSUE_STORE || '',
      requesting_store: first.REQUESTING_STORE || '',
      requestingStore: first.REQUESTING_STORE || '',
      totalItems: items.length,
      items
    };
  } catch (err) {
    console.error(`[getOracleStockIssueByDocNum] Error for ${cleanDocNum}:`, err.message);
    throw err;
  }
};

/**
 * Oracle HINAI PO Document List by Date (Section 12.4)
 * @param {string} dateStr - Formatted as DD-MM-YYYY
 * @param {string} orgstructcode - Default '2567859'
 */
export const getOraclePoDocNumbersByDate = async (dateStr, orgstructcode = '2567859') => {
  if (!dateStr || !String(dateStr).trim()) return [];
  const sql = `
    SELECT p.DOCNUMBER
    FROM purchaseorder p
    WHERE TO_CHAR(p.createddatetime, 'DD-MM-YYYY') = :dateStr
      AND p.orgstructcode = :orgstructcode
    ORDER BY p.createddatetime DESC
  `;
  const rows = await executeOracleQuery(sql, {
    dateStr: String(dateStr).trim(),
    orgstructcode: String(orgstructcode || '2567859').trim()
  });
  return rows.map((r) => r.DOCNUMBER).filter(Boolean);
};



