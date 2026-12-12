/**
 * Helper to determine base server URL dynamically or via environment config.
 */
export const getBaseServerUrl = (req) => {
  if (process.env.PUBLIC_API_URL) {
    return process.env.PUBLIC_API_URL.replace(/\/+$/, '');
  }
  if (process.env.APP_URL) {
    return process.env.APP_URL.replace(/\/+$/, '');
  }

  const proto = req?.headers?.['x-forwarded-proto'] || req?.protocol || 'http';
  const host = req?.headers?.['x-forwarded-host'] || req?.get?.('host') || `localhost:${process.env.PORT || 5017}`;
  return `${proto}://${host}`;
};

export const toFullFileUrl = (pathStr, req) => {
  if (!pathStr || typeof pathStr !== 'string') return pathStr || null;

  const serverBase = getBaseServerUrl(req);
  const basePath = (process.env.BASE_PATH || '/workorder-api').replace(/\/+$/, '');

  const urls = pathStr.split(',').map((p) => {
    let clean = p.trim().replace(/\\/g, '/');
    if (!clean) return '';
    if (clean.startsWith('http://') || clean.startsWith('https://')) {
      return clean;
    }
    if (clean.startsWith('/')) {
      clean = clean.substring(1);
    }
    const cleanBasePath = basePath.replace(/^\//, '');
    if (cleanBasePath && clean.startsWith(`${cleanBasePath}/`)) {
      return `${serverBase}/${clean}`;
    }
    return `${serverBase}${basePath}/${clean}`;
  }).filter(Boolean);

  return urls.length > 0 ? urls.join(',') : null;
};

export const toFullFileUrlsArray = (pathStr, req) => {
  const fullStr = toFullFileUrl(pathStr, req);
  if (!fullStr) return [];
  return fullStr.split(',').map((s) => s.trim()).filter(Boolean);
};
