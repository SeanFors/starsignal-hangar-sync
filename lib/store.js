const CUSTOM_URL_KEY = 'certifleet:hangar-sync:custom-url';
const LAST_SCAN_KEY = 'certifleet:hangar-sync:last-scan';
const LAST_SUMMARY_KEY = 'certifleet:hangar-sync:last-summary';
const SHIPS_ONLY_KEY = 'certifleet:hangar-sync:ships-only';

// Everything here is a convenience. If storage is full, blocked or damaged, syncing still works,
// so a failed read counts as "nothing saved" and a failed write is let go.
function read(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key, value) {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    // See above.
  }
}

function readJson(key) {
  try {
    return JSON.parse(read(key));
  } catch {
    return null;
  }
}

const forOrg = (key, profileOrg) => (profileOrg ? `${key}:${profileOrg}` : key);

export const loadCustomUrl = () => read(CUSTOM_URL_KEY) || '';
export const saveCustomUrl = (url) => write(CUSTOM_URL_KEY, url);

export const loadShipsOnly = () => read(SHIPS_ONLY_KEY) !== '0';
export const saveShipsOnly = (shipsOnly) => write(SHIPS_ONLY_KEY, shipsOnly ? '1' : '0');

/** The ship names of the previous scan, or null when there was none. */
export function loadPreviousNames(profileOrg) {
  const saved = readJson(forOrg(LAST_SCAN_KEY, profileOrg));
  if (Array.isArray(saved)) return saved;
  return Array.isArray(saved?.names) ? saved.names : null;
}

export function loadSnapshot(profileOrg) {
  const saved = readJson(forOrg(LAST_SUMMARY_KEY, profileOrg));
  return saved && typeof saved === 'object' ? saved : null;
}

export function saveScan(profileOrg, snapshot) {
  write(forOrg(LAST_SCAN_KEY, profileOrg), JSON.stringify(snapshot.ships.map((s) => s.name)));
  write(forOrg(LAST_SUMMARY_KEY, profileOrg), JSON.stringify(snapshot));
}
