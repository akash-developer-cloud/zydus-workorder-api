/**
 * Utility for Indian Standard Time (IST, UTC+05:30) Formatting in 12-Hour Format
 */

export const formatISTDateTime = (date) => {
  if (!date) return null;
  const d = new Date(date);
  if (isNaN(d.getTime())) return null;

  return d.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  }).toUpperCase();
};

export const formatISTDate = (date) => {
  if (!date) return null;
  const d = new Date(date);
  if (isNaN(d.getTime())) return null;

  return d.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  });
};

export const formatISTTime = (date) => {
  if (!date) return null;
  const d = new Date(date);
  if (isNaN(d.getTime())) return null;

  return d.toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true
  }).toUpperCase();
};

/**
 * Enriches Material Gate Pass entity with formatted IST 12-Hour date & time strings
 */
export const enrichGatePassWithISTDates = (pass) => {
  if (!pass) return null;
  const totalItems = Array.isArray(pass.items) ? pass.items.length : 0;
  const allReceived = totalItems > 0 && pass.items.every(it => (it.recQty || 0) >= it.qty);

  const site = pass.site || (pass.siteId ? {
    id: String(pass.siteId),
    siteCode: pass.siteCode || 'AHM',
    siteName: pass.siteName || 'Zydus Hospital Ahmedabad'
  } : null);

  const destinationSite = pass.destinationSite || (pass.destinationSiteId ? {
    id: String(pass.destinationSiteId),
    siteCode: pass.destinationSiteCode || '',
    siteName: pass.destinationSiteName || ''
  } : null);

  return {
    ...pass,
    site,
    destinationSite,
    allReceived,
    createdAtFormatted: formatISTDateTime(pass.createdAt),
    createdDateFormatted: formatISTDate(pass.createdAt),
    returnDateFormatted: formatISTDate(pass.returnDate),
    checkedDateFormatted: formatISTDateTime(pass.checkedDate),
    finallyApproveDateFormatted: formatISTDateTime(pass.finallyApproveDate),
    receivedDateFormatted: formatISTDate(pass.receivedDate),
    securityTimeFormatted: formatISTTime(pass.securityTime),
    updatedAtFormatted: formatISTDateTime(pass.updatedAt)
  };
};
