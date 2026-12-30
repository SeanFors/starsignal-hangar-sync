import assert from 'node:assert/strict';
import { test } from 'node:test';

import { normalizeShipKey } from '../lib/fleet.js';
import { EMPTY_PAGE, hangarPage, pledge, scan, shipPledge, SIGN_IN_PAGE } from './hangar-pages.js';

const names = (result) => result.ships.map((ship) => ship.name);
const PAGE_1 = hangarPage(shipPledge('1', 'Drake Cutlass Black'));
const PAGE_2 = hangarPage(shipPledge('2', 'Aegis Gladius'));

test('reads name, custom name, insurance, warbond and ids from a pledge', async () => {
  const page = hangarPage(
    pledge({
      id: '77',
      title: 'Standalone Ships - Anvil Carrack - Warbond',
      items: [{ title: 'Anvil Carrack', kind: 'Ship', customName: 'Long Haul' }],
      extras: '120 Months Insurance',
    }),
  );
  const { result } = await scan(page);
  assert.deepEqual(result, {
    status: 'complete',
    ships: [
      {
        name: 'Anvil Carrack',
        instanceId: 'rsi:77:0',
        pledgeId: '77',
        customName: 'Long Haul',
        insurance: '120M',
        warbond: true,
      },
    ],
    pagesScanned: 1,
    totalBlocks: 1,
    truncated: false,
  });
});

test('keeps the best insurance in a pledge', async () => {
  const extras = '6 Months Insurance, Lifetime Insurance, 10 Years Insurance';
  const { result } = await scan(
    hangarPage(pledge({ id: '1', title: 'Aegis Sabre', items: [], extras })),
  );
  assert.equal(result.ships[0].insurance, 'LTI');
});

test('keeps every hull of a pack, including two of the same ship', async () => {
  const hull = { title: 'Drake Dragonfly', kind: 'Ship' };
  const page = hangarPage(pledge({ id: '5', title: 'Package - Duo Pack', items: [hull, hull] }));
  const { result } = await scan(page);
  assert.deepEqual(
    result.ships.map((ship) => ship.instanceId),
    ['rsi:5:0', 'rsi:5:1'],
  );
});

test('skips gear, paints and upgrades unless asked for the whole hangar', async () => {
  const page = hangarPage(
    shipPledge('1', 'Drake Cutlass Black'),
    pledge({
      id: '2',
      title: 'Paints - Cutlass Skull',
      items: [{ title: 'Skull Paint', kind: 'Skin' }],
    }),
    pledge({ id: '3', title: 'Upgrade - Cutlass to Carrack Upgrade' }),
  );
  assert.deepEqual(names((await scan(page)).result), ['Drake Cutlass Black']);
  const everything = names((await scan(page, { shipsOnly: false })).result);
  assert.ok(everything.includes('Skull Paint'));
});

test('reads every page in order and reports progress', async () => {
  const { result, requests, progress } = await scan(PAGE_1, { answers: { 2: PAGE_2 } });
  assert.deepEqual(names(result), ['Drake Cutlass Black', 'Aegis Gladius']);
  assert.deepEqual(requests, [2, 3]);
  assert.deepEqual(
    progress.map(({ page, shipsFound }) => [page, shipsFound]),
    [
      [1, 1],
      [2, 2],
    ],
  );
});

test('starts from page 1 when another page is open', async () => {
  const { result } = await scan(PAGE_2, { search: '?page=2', answers: { 1: PAGE_1, 2: PAGE_2 } });
  assert.deepEqual(names(result), ['Drake Cutlass Black', 'Aegis Gladius']);
  assert.equal(result.pagesScanned, 2);
});

test('stops when RSI repeats a page or answers 404 past the end', async () => {
  const repeated = await scan(PAGE_1, { answers: { 2: PAGE_2, 3: PAGE_1 } });
  assert.equal(repeated.result.ships.length, 2);
  const missing = await scan(PAGE_1, { answers: { 2: PAGE_2, 3: 404 } });
  assert.equal(missing.result.ships.length, 2);
});

test('keeps ships without pledge ids that sit in the same place on two pages', async () => {
  const aurora = pledge({
    title: 'RSI Aurora MR',
    items: [{ title: 'RSI Aurora MR', kind: 'Ship' }],
  });
  const other = pledge({
    title: 'Aegis Gladius',
    items: [{ title: 'Aegis Gladius', kind: 'Ship' }],
  });
  const { result } = await scan(hangarPage(aurora), { answers: { 2: hangarPage(aurora, other) } });
  assert.deepEqual(names(result), ['RSI Aurora MR', 'RSI Aurora MR', 'Aegis Gladius']);
});

test('retries a page that fails for a moment', async () => {
  const { result, requests } = await scan(PAGE_1, { answers: { 2: ['offline', 503, PAGE_2] } });
  assert.equal(result.ships.length, 2);
  assert.deepEqual(requests, [2, 2, 2, 3]);
});

for (const answer of [500, 429, 'offline']) {
  test(`gives no ships when page 2 keeps failing (${answer})`, async () => {
    const { result } = await scan(PAGE_1, { answers: { 2: answer } });
    assert.deepEqual(result, { status: 'interrupted', page: 2 });
  });
}

test('gives no ships when the RSI session ends partway through', async () => {
  for (const answer of [401, 403, SIGN_IN_PAGE]) {
    const { result } = await scan(PAGE_1, { answers: { 2: answer } });
    assert.deepEqual(result, { status: 'signed-out' });
  }
});

test('tells a sign-in page from an empty hangar', async () => {
  assert.deepEqual((await scan(SIGN_IN_PAGE)).result, { status: 'signed-out' });
  const { result, requests } = await scan(EMPTY_PAGE);
  assert.equal(result.status, 'complete');
  assert.deepEqual(result.ships, []);
  assert.deepEqual(requests, []);
});

test('is not fooled by a hidden sign-in form that is on every page', async () => {
  const form = '<input type="password">';
  const open = `<body>${form}<ul class="list-items">${shipPledge('1', 'Aegis Gladius')}</ul></body>`;
  const { result } = await scan(open, { answers: { 2: `<body>${form}</body>` } });
  assert.equal(result.status, 'complete');
  assert.equal(result.ships.length, 1);
});

test('says so when it reaches the page limit', async () => {
  const answers = {};
  for (let page = 2; page <= 60; page++)
    answers[page] = hangarPage(shipPledge(String(page), 'Nox'));
  const { result } = await scan(PAGE_1, { answers });
  assert.equal(result.truncated, true);
  assert.equal(result.ships.length, 50);
});

test('normalizes names the same way as lib/fleet.js', async () => {
  const titles = ['Drake Cutlass Black', 'RSI Aurora MR', 'Origin 600i Explorer', 'Nox Kue'];
  const page = hangarPage(
    ...titles.map((title) => pledge({ title, items: [{ title, kind: 'Ship' }] })),
  );
  const { result } = await scan(page);
  assert.deepEqual(
    result.ships.map((ship) => ship.instanceId.split(':').pop()),
    titles.map(normalizeShipKey),
  );
});
