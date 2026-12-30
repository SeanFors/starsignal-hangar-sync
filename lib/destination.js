import { BRAND } from './brand.js';

const HOSTNAME =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;
const IPV6_HOST = /^\[[0-9a-f:]+\]$/i;

/** Checks a typed destination. A blank one is valid and means "use the default". */
export function validateCustomUrl(rawUrl) {
  const cleaned = String(rawUrl || '').trim();
  if (!cleaned) return { valid: true, url: '' };

  let parsed;
  try {
    parsed = new URL(cleaned);
  } catch {
    return {
      valid: false,
      error: 'Invalid URL — enter a full address starting with https:// or http://',
    };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { valid: false, error: 'Invalid URL — protocol must be https:// or http://' };
  }
  const { hostname } = parsed;
  if (hostname !== 'localhost' && !IPV6_HOST.test(hostname) && !HOSTNAME.test(hostname)) {
    return {
      valid: false,
      error: `Invalid hostname — enter a valid domain (e.g. ${BRAND.fleetUrl}).`,
    };
  }
  parsed.hash = '';
  return { valid: true, url: parsed.toString() };
}

/** Describes where a sync goes: the custom address when there is a usable one, else the default. */
export function resolveTargetSite(rawCustomUrl, defaultUrl = BRAND.fleetUrl) {
  const checked = validateCustomUrl(rawCustomUrl);
  const isCustom = checked.valid && checked.url !== '';
  const url = isCustom ? checked.url : defaultUrl;
  const { origin, hostname } = new URL(url);
  const host = hostname.replace(/^www\./, '');
  return {
    url,
    origin,
    host,
    filePrefix:
      url === BRAND.fleetUrl ? BRAND.filePrefix : `${host.replace(/[^a-z0-9]+/gi, '-')}-fleet`,
    isCustom,
  };
}

export function resolveOrgIdForTarget(site) {
  const host = String(site?.host || '').toLowerCase();
  const knownOrg = ['exoastra', 'containmentloss', 'certifleet'].find((org) => host.includes(org));
  return knownOrg ?? BRAND.orgId;
}
