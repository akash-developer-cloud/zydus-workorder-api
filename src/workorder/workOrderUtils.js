/**
 * Work Order & GRN calculation, date/FY, validation, and currency-in-words utilities.
 */

import {
  WO_ALLOWED_TAX_RATES,
  WO_ALLOWED_FREIGHT_TAX_RATES,
  WO_DEFAULT_LEGAL_CLAUSES
} from '../config/workOrderConfig.js';

export const ALLOWED_TAX_RATES = WO_ALLOWED_TAX_RATES;
export const ALLOWED_FREIGHT_TAX_RATES = WO_ALLOWED_FREIGHT_TAX_RATES;
export const DEFAULT_LEGAL_CLAUSES = WO_DEFAULT_LEGAL_CLAUSES;

export const round2 = (num) => {
  const n = Number(num);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
};

export const round5 = (num) => {
  const n = Number(num);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100000) / 100000;
};

/**
 * Evaluate date parts and Indian Financial Year (Apr-Mar) strictly in Asia/Kolkata (IST).
 */
export const getISTDateParts = (date = new Date()) => {
  const d = date instanceof Date ? date : new Date(date);
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(d);

  const map = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }

  const year = parseInt(map.year, 10);
  const month = parseInt(map.month, 10);
  const day = parseInt(map.day, 10);
  const yy = year % 100;
  const fy = month > 3 ? `${yy}-${yy + 1}` : `${yy - 1}-${yy}`;

  return {
    year,
    month,
    day,
    isoDate: `${map.year}-${map.month}-${map.day}`,
    fy
  };
};

/**
 * Parse ISO (YYYY-MM-DD) or dd-mm-yyyy / dd/mm/yyyy date strings into a UTC midnight Date for DATE columns.
 */
export const parseDateOnly = (input) => {
  if (!input) return null;
  if (input instanceof Date) {
    if (isNaN(input.getTime())) return null;
    return new Date(Date.UTC(input.getUTCFullYear(), input.getUTCMonth(), input.getUTCDate()));
  }

  const str = String(input).trim();
  if (!str) return null;

  const isoMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]) - 1;
    const d = Number(isoMatch[3]);
    const dt = new Date(Date.UTC(y, m, d));
    return isNaN(dt.getTime()) ? null : dt;
  }

  const dmyMatch = str.match(/^(\d{2})[-/](\d{2})[-/](\d{4})$/);
  if (dmyMatch) {
    const d = Number(dmyMatch[1]);
    const m = Number(dmyMatch[2]) - 1;
    const y = Number(dmyMatch[3]);
    const dt = new Date(Date.UTC(y, m, d));
    return isNaN(dt.getTime()) ? null : dt;
  }

  const parsed = new Date(str);
  if (isNaN(parsed.getTime())) return null;
  return new Date(Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate()));
};

/**
 * Build IST start-of-day and end-of-day Date objects for TIMESTAMPTZ range queries.
 */
export const toISTDayBounds = (dateStr) => {
  const dt = parseDateOnly(dateStr);
  if (!dt) return null;
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return {
    start: new Date(`${y}-${m}-${d}T00:00:00.000+05:30`),
    end: new Date(`${y}-${m}-${d}T23:59:59.999+05:30`)
  };
};

export const formatDateDdMmmYyyy = (dateInput) => {
  if (!dateInput) return '-';
  const d = new Date(dateInput);
  if (isNaN(d.getTime())) return '-';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'numeric',
    year: 'numeric'
  }).formatToParts(d);
  const map = {};
  for (const p of parts) if (p.type !== 'literal') map[p.type] = p.value;
  return `${map.day}-${months[Number(map.month) - 1]}-${map.year}`;
};

export const formatDateDmy = (dateInput) => {
  if (!dateInput) return '-';
  const d = new Date(dateInput);
  if (isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('en-GB', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  });
};

export const formatPdfDateTime = (dateInput) => {
  if (!dateInput) return '-';
  const d = new Date(dateInput);
  if (isNaN(d.getTime())) return '-';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Kolkata',
    month: 'numeric',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true
  }).formatToParts(d);
  const map = {};
  for (const p of parts) if (p.type !== 'literal') map[p.type] = p.value;
  const period = (map.dayPeriod || '').toLowerCase();
  return `${months[Number(map.month) - 1]} ${map.day}, ${map.year} ${map.hour}:${map.minute} ${period}`;
};

export const calculateWorkOrderItem = (rawItem) => {
  const qty = round2(rawItem.qty);
  const rate = round5(rawItem.rate);
  const discount = round2(rawItem.discount ?? 0);
  const percentRupee = String(rawItem.discountType ?? rawItem.percentRupee ?? '').trim();
  const tax = round2(rawItem.tax ?? 0);

  const grossAmount = qty * rate;
  let discountAmt = 0;
  if (percentRupee === '%') {
    discountAmt = (grossAmount * discount) / 100;
  } else if (percentRupee === 'rupee') {
    discountAmt = discount;
  }
  discountAmt = round2(discountAmt);

  const netBeforeTax = Math.max(0, grossAmount - discountAmt);
  const taxAmt = round2(netBeforeTax * (tax / 100));
  const netAmt = round2(netBeforeTax + taxAmt);

  return {
    description: String(rawItem.description || '').trim(),
    qty,
    um: String(rawItem.um || '').trim(),
    rate,
    discount,
    percentRupee,
    discountAmt,
    tax,
    taxAmt,
    netAmt
  };
};

export const calculateFreight = (rawFreight = {}) => {
  const freightAmt = round2(rawFreight.freightAmt ?? rawFreight.freight_amt ?? rawFreight.freight_charge ?? 0);
  const freightTax = parseInt(rawFreight.freightTax ?? rawFreight.freight_tax ?? 0, 10) || 0;
  const freightTaxAmt = round2(freightAmt * (freightTax / 100));
  const netFreightAmt = round2(freightAmt + freightTaxAmt);
  const freightDescription = String(rawFreight.freightDescription ?? rawFreight.freight_description ?? '').trim();

  return {
    freightAmt,
    freightTax,
    freightTaxAmt,
    netFreightAmt,
    freightDescription
  };
};

export const calculateGrnItemAmount = (woItem, receivedQty) => {
  const woQty = Number(woItem.qty) || 0;
  const rate = Number(woItem.rate) || 0;
  const discAmt = Number(woItem.discountAmt) || 0;
  const taxAmt = Number(woItem.taxAmt) || 0;
  const rqty = round2(receivedQty);

  if (woQty <= 0 || rqty <= 0) {
    return 0;
  }

  const perDiscount = (discAmt / woQty) * rqty;
  const perTax = (taxAmt / woQty) * rqty;
  return round2(rqty * rate - perDiscount + perTax);
};

export const computeWorkOrderStatusFromItems = (items = []) => {
  if (!items || items.length === 0) return 'Pending';
  const allZero = items.every((it) => round2(it.receivedQty) <= 0);
  if (allZero) return 'Pending';
  const allFull = items.every((it) => round2(it.receivedQty) >= round2(it.qty));
  if (allFull) return 'Closed';
  return 'Partially Close';
};

export const getDisplayApprovedStatus = (wo) => {
  if (!wo) return '';
  if (wo.status === 'Cancel') return 'Cancel';
  if (wo.status === 'Closed') return 'Closed';
  return wo.approvedStatus;
};

export const convertToIndianCurrency = (amount, mode = 'wo') => {
  const num = Number(amount);
  if (!Number.isFinite(num) || num < 0) return 'Rupees: Zero Only.';

  const ones = [
    '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
    'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
    'Seventeen', 'Eighteen', 'Nineteen'
  ];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  const twoDigits = (n) => {
    if (n === 0) return '';
    if (n < 20) return ones[n];
    const t = Math.floor(n / 10);
    const o = n % 10;
    return `${tens[t]}${o ? ' ' + ones[o] : ''}`.trim();
  };

  const integerToWords = (n) => {
    if (n === 0) return 'Zero';
    const crore = Math.floor(n / 10000000);
    const lakh = Math.floor((n % 10000000) / 100000);
    const thousand = Math.floor((n % 100000) / 1000);
    const hundred = Math.floor((n % 1000) / 100);
    const rest = n % 100;

    const parts = [];
    if (crore > 0) parts.push(`${integerToWords(crore)} Crore`);
    if (lakh > 0) parts.push(`${twoDigits(lakh)} Lakh`);
    if (thousand > 0) parts.push(`${twoDigits(thousand)} Thousand`);
    if (hundred > 0) parts.push(`${ones[hundred]} Hundred`);
    if (rest > 0) parts.push(twoDigits(rest));
    return parts.join(' ').trim();
  };

  const fixed = round2(num).toFixed(2);
  const [rupeesStr, paiseStr] = fixed.split('.');
  const rupees = parseInt(rupeesStr, 10);
  const paise = parseInt(paiseStr, 10);

  const rupeeWords = integerToWords(rupees);
  if (paise > 0) {
    const paiseWords = twoDigits(paise);
    const paiseLabel = mode === 'grn' ? `And Paise ${paiseWords}` : `Rupees Paise ${paiseWords}`;
    return `Rupees: ${rupeeWords} ${paiseLabel} Only.`;
  }
  return `Rupees: ${rupeeWords} Only.`;
};
