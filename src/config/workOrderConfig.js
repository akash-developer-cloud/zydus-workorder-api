/**
 * Centralized Work Order Configuration (Backend)
 * Single source of truth for Work Order constants, validation sets, numbering,
 * PDF defaults, upload rules, site matching fallbacks, and default legal clauses.
 */

export const WO_NUMBER_ORG_PREFIX = 'ZHHRPL';
export const WO_EXCLUDED_CREATE_SITE_ID = 3; // Columbia Asia excluded from WO Create
export const WO_HINAI_DEFAULT_ORGSTRUCT_CODE = '2567859';
export const WO_DEFAULT_RIGHTS = '1';

export const WO_PERMISSIONS = {
  CREATE: 'CREATE',
  READ: 'READ',
  UPDATE: 'UPDATE',
  DELETE: 'DELETE',
  WO: 'WO',
  GRN: 'GRN',
  APPROVE: 'WO_APPROVE',
  CANCEL_APPROVED: 'WO_CANCEL_APPROVED',
  REPORTS_READ: 'WO_REPORTS_READ'
};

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
  { siteId: 2, mstId: 1, headers: ['ZHAH'], codes: ['AHM'], nameIncludes: ['ahmedabad'], headerImage: 'ZAH_header.png', siteCode: 'AHM', fallbackName: 'Zydus Hospital Ahmedabad' },
  { siteId: 14, mstId: 2, headers: ['ZHAN'], codes: ['AND', 'ANAND'], nameIncludes: ['anand'], headerImage: 'ZAN_header.png', siteCode: 'AND', fallbackName: 'Zydus Hospital Anand' },
  { siteId: 4, mstId: 3, headers: ['ZHVH'], codes: ['VAD'], nameIncludes: ['vadodara'], headerImage: 'ZVH_header.png', siteCode: 'VAD', fallbackName: 'Zydus Hospital Vadodara' },
  { siteId: 2567859, mstId: 4, headers: ['ZHSH'], codes: ['ZSH'], nameIncludes: ['sitapur'], headerImage: 'ZSH_header.png', siteCode: 'ZSH', fallbackName: 'Zydus Hospital Sitapur' },
  { siteId: 5, mstId: 5, headers: ['ZHCH'], codes: ['ZCH', 'AHM/ZCH'], nameIncludes: ['cancer'], headerImage: 'ZCH_header.png', siteCode: 'AHM/ZCH', fallbackName: 'Zydus Cancer Hospital' },
  { siteId: 100, mstId: null, headers: ['ZHSU'], codes: ['ZHSU'], nameIncludes: ['surat'], headerImage: 'ZHSU_header.png', siteCode: 'ZHSU', fallbackName: 'SURAT HOSPITAL' },
  { siteId: 3, mstId: null, headers: [], codes: ['AHM/CA'], nameIncludes: ['columbia'], headerImage: 'ZAH_header.png', siteCode: 'AHM/CA', fallbackName: 'Columbia Asia' }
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
  WO_PERMISSIONS,
  WO_ALLOWED_TAX_RATES,
  WO_ALLOWED_FREIGHT_TAX_RATES,
  WO_LEGACY_PRIVILEGED_CANCEL_USERNAMES,
  WO_PDF_DEFAULTS,
  WO_UPLOAD_CONFIG,
  WO_ZYDUS_SITE_MATCH_RULES,
  WO_DEFAULT_LEGAL_CLAUSES
};
