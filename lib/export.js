/** Packs the fleet into a URL fragment, which browsers never send to the server. */
export function encodeImportPayload(ships) {
  const json = JSON.stringify({ v: 2, replaceRsi: true, ships });
  let binary = '';
  for (const byte of new TextEncoder().encode(json)) binary += String.fromCharCode(byte);
  return `#import=${encodeURIComponent(btoa(binary))}`;
}

/** Quotes a CSV cell, and stops spreadsheets from running a ship name as a formula. */
export function csvEscape(value) {
  const text = String(value ?? '');
  const safeText = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safeText.replace(/"/g, '""')}"`;
}

export function buildCsvContent(ships) {
  const rows = ships.map((ship) => [
    ship.name,
    ship.customName,
    ship.insurance,
    ship.instanceId,
    Boolean(ship.warbond),
  ]);
  return [
    'ship,custom_name,insurance,instance_id,warbond',
    ...rows.map((row) => row.map(csvEscape).join(',')),
  ].join('\n');
}

export function buildJsonContent(ships, { exportedAt, source, version }) {
  return JSON.stringify({ exportedAt, source, version, ships }, null, 2);
}
