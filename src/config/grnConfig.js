/**
 * Centralized GRN Configuration (Backend)
 * Single source of truth for GRN constants, numbering, locking,
 * upload rules, and PDF defaults.
 */

import {
  WO_ALLOWED_FREIGHT_TAX_RATES,
  WO_LEGACY_PRIVILEGED_CANCEL_USERNAMES,
  WO_PDF_DEFAULTS,
  WO_PERMISSIONS,
  WO_UPLOAD_CONFIG
} from './workOrderConfig.js';

export const GRN_NUMBER_ORG_PREFIX = 'ZHHRPL';
export const GRN_ADVISORY_LOCK_KEY = 9001001;
export const GRN_PERMISSIONS = WO_PERMISSIONS;

export const GRN_ALLOWED_FREIGHT_TAX_RATES = WO_ALLOWED_FREIGHT_TAX_RATES;
export const GRN_LEGACY_PRIVILEGED_CANCEL_USERNAMES = WO_LEGACY_PRIVILEGED_CANCEL_USERNAMES;

export const GRN_PDF_DEFAULTS = {
  headerImage: WO_PDF_DEFAULTS.headerImage,
  signatoryName: WO_PDF_DEFAULTS.signatoryName,
  mobilePrefix: WO_PDF_DEFAULTS.mobilePrefix
};

export const GRN_UPLOAD_CONFIG = {
  ...WO_UPLOAD_CONFIG,
  dir: 'uploads/grns'
};

export default {
  GRN_NUMBER_ORG_PREFIX,
  GRN_ADVISORY_LOCK_KEY,
  GRN_PERMISSIONS,
  GRN_ALLOWED_FREIGHT_TAX_RATES,
  GRN_LEGACY_PRIVILEGED_CANCEL_USERNAMES,
  GRN_PDF_DEFAULTS,
  GRN_UPLOAD_CONFIG
};
