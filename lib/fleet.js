const PLEDGE_PREFIX =
  /^(?:standalone\s+ships?|game\s+packages?|packages?|starter\s+packs?|combo)\s*[-–:]\s*/i;
const MANUFACTURER =
  /^(?:aegis|anvil|aopoa|argo|banu|consolidated\s+outland|crusader|drake|esperia|gatac|greycat|kruger|mirai|misc|musashi|origin|roberts\s+space\s+industries|rsi|tumbril|vanduul|xian)\s+/i;
const MAX_NEW_NAMES_SHOWN = 3;

/** Reduces a ship name to a key that matches however RSI titles it. lib/scanner.js has a copy. */
export function normalizeShipKey(name) {
  const base = String(name || '')
    .toLowerCase()
    .replace(PLEDGE_PREFIX, '')
    .replace(/\b(?:warbond|lti|lifetime\s+insurance)\b/gi, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  const withoutManufacturer = base.replace(MANUFACTURER, '').trim();
  return withoutManufacturer.length >= 2 ? withoutManufacturer : base;
}

/** Counts how many of each hull there are, so owning two of a ship isn't the same as owning one. */
function countHulls(names) {
  const counts = new Map();
  for (const name of names) {
    const key = normalizeShipKey(name);
    if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

export function computeFleetStats(ships) {
  let duplicates = 0;
  for (const count of countHulls(ships.map((ship) => ship.name)).values()) duplicates += count - 1;
  return {
    total: ships.length,
    ltiCount: ships.filter((ship) => String(ship.insurance || '').toUpperCase() === 'LTI').length,
    namedCount: ships.filter((ship) => String(ship.customName || '').trim() !== '').length,
    multiCount: duplicates,
  };
}

function describeDelta(added, removed) {
  if (added > 0 && removed > 0)
    return { deltaBadge: `+${added} new / -${removed}`, deltaTone: 'ok' };
  if (added > 0) return { deltaBadge: `+${added} new`, deltaTone: 'ok' };
  if (removed > 0) return { deltaBadge: `-${removed} removed`, deltaTone: 'warn' };
  return { deltaBadge: 'Up to date', deltaTone: 'neutral' };
}

/** Compares a scan with the ship names of the last one. Pass null when there was no last one. */
export function computeHangarDelta(ships, previousNames) {
  if (!Array.isArray(previousNames)) {
    return { deltaBadge: 'Initial sync', deltaTone: 'ok', detailText: '' };
  }

  const unmatched = countHulls(previousNames);
  const addedNames = [];
  for (const { name } of ships) {
    const key = normalizeShipKey(name);
    if (!key) continue;
    const remaining = unmatched.get(key) ?? 0;
    if (remaining > 0) unmatched.set(key, remaining - 1);
    else addedNames.push(name);
  }
  const removedCount = [...unmatched.values()].reduce((sum, count) => sum + count, 0);

  const hiddenCount = addedNames.length - MAX_NEW_NAMES_SHOWN;
  const shownNames = addedNames.slice(0, MAX_NEW_NAMES_SHOWN).join(', ');
  const more = hiddenCount > 0 ? ` +${hiddenCount} more` : '';
  return {
    ...describeDelta(addedNames.length, removedCount),
    detailText: shownNames && `New: ${shownNames}${more}`,
  };
}

/** Rows for the roster: identical unnamed ships share a row, and each christened ship has its own. */
export function groupShipsForPreview(ships) {
  const rows = [];
  const unnamedRows = new Map();

  for (const ship of ships) {
    if (!ship?.name) continue;
    const row = {
      name: ship.name,
      customName: String(ship.customName || '').trim(),
      insurance: String(ship.insurance || '').toUpperCase(),
      warbond: Boolean(ship.warbond),
      count: 1,
    };
    const groupKey = `${normalizeShipKey(row.name)}|${row.insurance}|${row.warbond}`;
    const existing = row.customName ? undefined : unnamedRows.get(groupKey);
    if (existing) {
      existing.count += 1;
      continue;
    }
    if (!row.customName) unnamedRows.set(groupKey, row);
    rows.push(row);
  }

  const compare = new Intl.Collator(undefined, { sensitivity: 'base' }).compare;
  return rows.sort(
    (a, b) =>
      compare(a.name, b.name) ||
      Number(a.customName === '') - Number(b.customName === '') ||
      compare(a.customName, b.customName),
  );
}
