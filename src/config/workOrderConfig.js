/**
 * Centralized Work Order Configuration (Backend)
 * Single source of truth for Work Order constants, validation sets, numbering,
 * PDF defaults, upload rules, site matching fallbacks, and default legal clauses.
 */

export const WO_NUMBER_ORG_PREFIX = 'ZHHRPL';
export const WO_EXCLUDED_CREATE_SITE_ID = 3; // Columbia Asia excluded from WO Create
export const WO_HINAI_DEFAULT_ORGSTRUCT_CODE = '2567859';
export const WO_DEFAULT_RIGHTS = '1';

export const WO_ALLOWED_TAX_RATES = new Set([0, 5, 12, 18, 28]);
export const WO_ALLOWED_FREIGHT_TAX_RATES = new Set([0, 5, 12, 18]);

export const WO_LEGACY_PRIVILEGED_CANCEL_USERNAMES = ['12212007', '12308014', '10000365'];

export const WO_PDF_DEFAULTS = {
  headerImage: 'ZAH_header.png',
  signatoryName: 'For, Zydus Hospitals & Healthcare Research Pvt. Ltd.',
  jurisdictionSubtitle: '(Subject to Ahmedabad Jurisdiction)',
  mobilePrefix: '+91'
};

export const WO_UPLOAD_CONFIG = {
  dir: 'uploads/workorders',
  maxFileSizeBytes: 8 * 1024 * 1024,
  maxFiles: 20,
  allowedExtensions: new Set(['.pdf', '.doc', '.docx', '.xls', '.xlsx', '.csv', '.png', '.jpg', '.jpeg']),
  allowedMimeTypes: new Set([
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'text/csv',
    'application/csv',
    'text/plain',
    'image/png',
    'image/jpeg',
    'image/jpg',
    'image/pjpeg',
    'application/octet-stream'
  ])
};

export const WO_ZYDUS_SITE_MATCH_RULES = [
  { siteId: 2, headers: ['ZHAH'], codes: ['AHM'], nameIncludes: ['ahmedabad'] },
  { siteId: 14, headers: ['ZHAN'], codes: ['AND', 'ANAND'], nameIncludes: ['anand'] },
  { siteId: 4, headers: ['ZHVH'], codes: ['VAD'], nameIncludes: ['vadodara'] },
  { siteId: 5, headers: ['ZHCH'], codes: ['ZCH', 'AHM/ZCH'], nameIncludes: ['cancer'] },
  { siteId: 2567859, headers: ['ZHSH'], codes: ['ZSH'], nameIncludes: ['sitapur'] },
  { siteId: 100, headers: ['ZHSU'], codes: ['ZHSU'], nameIncludes: ['surat'] },
  { siteId: 3, headers: [], codes: ['AHM/CA'], nameIncludes: ['columbia'] }
];

export const WO_DEFAULT_LEGAL_CLAUSES = {
  penalty:
    'Zydus Hospital and Service Provider recognize that time is of the essence here and Zydus Hospital will suffer financial loss if the Work is not complete within 15 days of raising of complaint or due date for preventive maintenance, plus any extensions thereof allowed. If the Service Provider fails to perform the Work within the specified time, Zydus Hospital and Service Provider agree that as liquidated damages, shall pay a penalty of 2% if any work gets delayed beyond 15 days (other than compressor overhauling, coil replacement or any major breakdown) and would be limited to maximum 5% of AMC value. This penalty will be in addition to the right of Zydus Hospital to cancel the Purchase Order/ Work Order.',
  indemnity:
    'The Service Provider hereby irrevocably and unconditionally agrees to indemnify and hold Zydus Hospital and its respective officers, directors, employees and agents, harmless from and against any and all liabilities, losses, damages, expenses or the like which may be suffered by Company, from (a) any misrepresentation or breach of any obligation, representation or warranty made by the Service Provider for this order; or (b) non-fulfilment of or failure to perform any covenant or obligation under this order by the Service Provider.',
  termination:
    'Zydus Hospital may terminate this order by providing a notice of 24 (twenty-four) hours if Service Provider fails to provide services and it has continued for a period of 30 (thirty) days or more.',
  governing:
    'This order and all questions of its interpretation shall be construed in accordance with the laws of India. The Parties hereby agree and submit to the exclusive jurisdiction of the courts located in Ahmedabad, India.',
  safetyClause:
    'Contractors and Third Party Vendors will be allowed to work in Hospital Premises only if they Adhere to all the conditions mentioned in the mandatory Work Permit issued by the Fire Safety officer for height work, welding work, confined space work, Electrical work, Wooden work and civil work.'
};

export default {
  WO_NUMBER_ORG_PREFIX,
  WO_EXCLUDED_CREATE_SITE_ID,
  WO_HINAI_DEFAULT_ORGSTRUCT_CODE,
  WO_DEFAULT_RIGHTS,
  WO_ALLOWED_TAX_RATES,
  WO_ALLOWED_FREIGHT_TAX_RATES,
  WO_LEGACY_PRIVILEGED_CANCEL_USERNAMES,
  WO_PDF_DEFAULTS,
  WO_UPLOAD_CONFIG,
  WO_ZYDUS_SITE_MATCH_RULES,
  WO_DEFAULT_LEGAL_CLAUSES
};
