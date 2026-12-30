import assert from 'node:assert/strict';
import { test } from 'node:test';

import { resolveOrgIdForTarget, resolveTargetSite, validateCustomUrl } from '../lib/destination.js';
import { buildCsvContent, encodeImportPayload } from '../lib/export.js';
import { computeFleetStats, computeHangarDelta, groupShipsForPreview } from '../lib/fleet.js';
import { describeScanProblem, describeSync, formatRelativeTime } from '../lib/wording.js';

const ships = (...names) => names.map((name) => ({ name }));

test('delta counts copies of a ship, not only its name', () => {
  const before = ['Drake Cutlass Black', 'Nox'];
  const bought = computeHangarDelta(ships('Cutlass Black', 'Drake Cutlass Black', 'Nox'), before);
  assert.equal(bought.deltaBadge, '+1 new');
  assert.equal(bought.detailText, 'New: Drake Cutlass Black');
  const melted = computeHangarDelta(ships('Nox'), ['Nox', 'Nox']);
  assert.deepEqual([melted.deltaBadge, melted.deltaTone], ['-1 removed', 'warn']);
  assert.equal(computeHangarDelta(ships('Sabre'), ['Nox']).deltaBadge, '+1 new / -1');
  assert.equal(computeHangarDelta(ships('Nox'), ['Nox']).deltaBadge, 'Up to date');
  assert.equal(computeHangarDelta(ships('Nox'), null).deltaBadge, 'Initial sync');
});

test('delta lists three new ships and counts the rest', () => {
  const { detailText } = computeHangarDelta(ships('Nox', 'Sabre', 'Idris', 'Hawk', 'Vulture'), []);
  assert.equal(detailText, 'New: Nox, Sabre, Idris +2 more');
});

test('stats count LTI, named and duplicate hulls', () => {
  const fleet = [
    { name: 'Nox', insurance: 'LTI', customName: 'Moth' },
    { name: 'Nox', insurance: '6M' },
    { name: 'Nox' },
  ];
  assert.deepEqual(computeFleetStats(fleet), {
    total: 3,
    ltiCount: 1,
    namedCount: 1,
    multiCount: 2,
  });
});

test('roster groups identical ships and keeps christened ones apart', () => {
  const rows = groupShipsForPreview([
    { name: 'Nox' },
    { name: 'Nox' },
    { name: 'Nox', customName: 'Moth' },
    { name: 'Hawk' },
  ]);
  assert.deepEqual(
    rows.map((row) => [row.name, row.customName, row.count]),
    [
      ['Hawk', '', 1],
      ['Nox', 'Moth', 1],
      ['Nox', '', 2],
    ],
  );
});

test('import payload survives accents and symbols', () => {
  const fleet = [{ name: 'San’tok.yāi', customName: 'Étoile 🚀' }];
  const hash = encodeImportPayload(fleet);
  const encoded = decodeURIComponent(hash.replace('#import=', ''));
  const payload = JSON.parse(Buffer.from(encoded, 'base64').toString('utf8'));
  assert.deepEqual(payload, { v: 2, replaceRsi: true, ships: fleet });
});

test('CSV quotes cells and defuses spreadsheet formulas', () => {
  const csv = buildCsvContent([
    { name: 'Nox', customName: '=HYPERLINK("http://x")', insurance: 'LTI', instanceId: 'rsi:1:0' },
  ]);
  assert.equal(
    csv,
    'ship,custom_name,insurance,instance_id,warbond\n' +
      '"Nox","\'=HYPERLINK(""http://x"")","LTI","rsi:1:0","false"',
  );
});

test('custom destinations must be real web addresses', () => {
  for (const bad of ['certifleet', 'javascript:alert(1)', 'file:///etc/passwd', 'https://nodots']) {
    assert.equal(validateCustomUrl(bad).valid, false, bad);
  }
  assert.equal(validateCustomUrl(' https://a.org/fleet#x ').url, 'https://a.org/fleet');
  assert.equal(validateCustomUrl('http://localhost:3000/fleet').valid, true);
  assert.deepEqual(validateCustomUrl(''), { valid: true, url: '' });
});

test('destination falls back to the default it is given', () => {
  const standard = resolveTargetSite('');
  assert.deepEqual(
    [standard.host, standard.filePrefix, standard.isCustom],
    ['certifleet.org', 'certifleet-fleet', false],
  );
  const org = resolveTargetSite('', 'https://starsignal.containmentloss.com/fleet');
  assert.deepEqual([org.host, org.isCustom], ['starsignal.containmentloss.com', false]);
  assert.equal(resolveOrgIdForTarget(org), 'containmentloss');
  const custom = resolveTargetSite('https://www.my-org.net/fleet');
  assert.deepEqual([custom.filePrefix, custom.isCustom], ['my-org-net-fleet', true]);
  assert.equal(resolveOrgIdForTarget(custom), 'certifleet');
});

test('scan problems say what happened, and a usable scan has none', () => {
  const complete = { status: 'complete', totalBlocks: 0, ships: [] };
  assert.match(describeScanProblem({ status: 'signed-out' }).message, /sign-in required/);
  assert.match(describeScanProblem({ status: 'interrupted', page: 4 }).message, /page 4.*nothing/);
  assert.match(describeScanProblem(complete).message, /appears empty/);
  assert.match(describeScanProblem({ ...complete, totalBlocks: 1 }).message, /Scanned 1 pledge,/);
  assert.equal(describeScanProblem({ ...complete, ships: ships('Nox') }), null);
});

test('sync outcome warns when Glass failed or the scan was cut short', () => {
  const sync = { shipCount: 1, pagesScanned: 2, host: 'a.org', glassLabel: 'Glass' };
  assert.deepEqual(describeSync({ ...sync, truncated: false, glass: 'synced' }), {
    message: 'Synced 1 ship (2 pages) to a.org + Glass!',
    tone: 'ok',
  });
  assert.equal(describeSync({ ...sync, truncated: false, glass: 'failed' }).tone, 'warn');
  assert.match(describeSync({ ...sync, truncated: true, glass: 'skipped' }).message, /50-page/);
});

test('relative time covers each range and bad input', () => {
  const now = Date.parse('2026-01-10T00:00:00Z');
  const ago = (seconds) => formatRelativeTime(new Date(now - seconds * 1000).toISOString(), now);
  assert.deepEqual([10, 300, 7200, 172800].map(ago), ['Just now', '5m ago', '2h ago', '2d ago']);
  assert.equal(formatRelativeTime('nonsense', now), '');
});
