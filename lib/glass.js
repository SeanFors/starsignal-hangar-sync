/** The CertiFleet Glass companion app, which listens on this computer only. */
export const GLASS_URL = 'http://127.0.0.1:47110';

const PROBE_TIMEOUT_MS = 1200;
const PUSH_TIMEOUT_MS = 2500;

/** Resolves to whether Glass accepted the request. Glass is optional, so not running is no error. */
async function request(path, init) {
  try {
    const res = await fetch(`${GLASS_URL}${path}`, init);
    return res.ok;
  } catch {
    return false;
  }
}

function post(path, body) {
  return request(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(PUSH_TIMEOUT_MS),
  });
}

export function probeGlass() {
  return request('/api/snapshot', { signal: AbortSignal.timeout(PROBE_TIMEOUT_MS) });
}

export function pushFleetToGlass(ships, org) {
  return post('/api/fleet/import', { ships, source: 'rsi-hangar-sync', replaceSource: true, org });
}

export function selectGlassOrg(org) {
  return post('/api/fleet/org', { org });
}
