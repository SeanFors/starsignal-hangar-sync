import assert from 'node:assert/strict';
import { test } from 'node:test';

import { completeScan, openPopup, settle } from './popup-page.js';

const SUMMARY_KEY = 'certifleet:hangar-sync:last-summary';
const URL_KEY = 'certifleet:hangar-sync:custom-url';
const glassOk = () => Promise.resolve({ ok: true });

test('offers to open RSI when the active tab is something else', async () => {
  const popup = await openPopup({ tabUrl: 'https://example.com/' });
  assert.equal(popup.byId('btn-sync-web').classList.contains('hidden'), true);
  assert.equal(popup.byId('btn-csv').disabled, true);
  await popup.click('btn-open-rsi');
  assert.equal(popup.tabs[0].url, 'https://robertsspaceindustries.com/account/pledges');
});

test('sync opens the fleet page with the scan and saves it', async () => {
  const popup = await openPopup({ scan: () => completeScan('Nox', 'Nox') });
  await popup.click('btn-sync-web');
  assert.match(popup.tabs[0].url, /^https:\/\/www\.certifleet\.org\/fleet#import=/);
  assert.equal(popup.tabs[0].active, true);
  assert.equal(popup.status(), 'Synced 2 ships (1 page) to certifleet.org!');
  assert.equal(popup.byId('kpi-multi').textContent, '1');
  assert.equal(JSON.parse(popup.localStorage.getItem(SUMMARY_KEY)).ships.length, 2);
});

test('a scan that was cut off syncs nothing and keeps the saved fleet', async () => {
  const saved = { [SUMMARY_KEY]: JSON.stringify({ ships: [{ name: 'Nox' }] }) };
  for (const result of [
    { status: 'interrupted', page: 3 },
    { status: 'signed-out' },
    null, // what the browser gives when the scanner throws
  ]) {
    const popup = await openPopup({ saved, scan: () => result, glass: glassOk });
    await popup.click('btn-sync-web');
    assert.equal(popup.tabs.length, 0);
    assert.equal(popup.byId('status').className, 'status-error');
    assert.equal(popup.localStorage.getItem(SUMMARY_KEY), saved[SUMMARY_KEY]);
    assert.deepEqual(
      popup.glassRequests.map((request) => request.path),
      ['/api/snapshot'],
    );
    assert.equal(popup.byId('btn-sync-web').disabled, false);
  }
});

test('says so when the fleet page could not be opened', async () => {
  const popup = await openPopup({ createTab: () => Promise.reject(new Error('No window')) });
  await popup.click('btn-sync-web');
  assert.equal(popup.status(), 'No window');
  assert.equal(popup.byId('target-web').dataset.state, 'ready');
});

test('waits for a slow Glass check instead of skipping Glass', async () => {
  let answerProbe;
  const glass = (url) =>
    url.endsWith('/api/snapshot') ? new Promise((resolve) => (answerProbe = resolve)) : glassOk();
  const popup = await openPopup({ glass });
  await popup.click('btn-sync-web');
  assert.equal(popup.tabs.length, 0);
  answerProbe({ ok: true });
  await settle();
  assert.equal(popup.glassRequests[1].path, '/api/fleet/import');
  assert.equal(popup.glassRequests[1].body.org, 'certifleet');
  assert.match(popup.status(), /\+ CertiFleet Glass!/);
});

test('a failed Glass push leaves a warning and can be retried', async () => {
  let isRefusing = true;
  const glass = (url) => Promise.resolve({ ok: url.endsWith('/api/snapshot') || !isRefusing });
  const popup = await openPopup({ glass });
  await popup.click('btn-sync-web');
  assert.equal(popup.tabs[0].active, false);
  assert.equal(popup.byId('target-glass').dataset.state, 'failed');
  isRefusing = false;
  await popup.click('target-glass');
  assert.equal(popup.byId('target-glass').dataset.state, 'synced');
});

test('the destination cannot change while a sync is running', async () => {
  let finishScan;
  const popup = await openPopup({ scan: () => new Promise((resolve) => (finishScan = resolve)) });
  await popup.click('btn-sync-web');
  for (const id of ['btn-save-url', 'btn-reset-url', 'custom-url-input', 'toggle-ships-only']) {
    assert.equal(popup.byId(id).disabled, true, id);
  }
  finishScan(completeScan('Nox'));
  await settle();
  assert.equal(popup.byId('btn-save-url').disabled, false);
});

test('saves and resets a custom destination, and refuses a bad one', async () => {
  const popup = await openPopup();
  popup.byId('custom-url-input').value = 'nope';
  await popup.click('btn-save-url');
  assert.equal(popup.byId('status').className, 'status-error');
  assert.equal(popup.localStorage.getItem(URL_KEY), null);

  popup.byId('custom-url-input').value = 'https://my-org.net/fleet';
  await popup.click('btn-save-url');
  assert.equal(popup.byId('target-web-host').textContent, 'my-org.net');
  assert.equal(popup.byId('custom-url-pill').textContent, 'Custom');
  await popup.click('btn-reset-url');
  assert.equal(popup.byId('target-web-host').textContent, 'certifleet.org');
});

test('exports the saved fleet off RSI, and repeats its page-limit warning', async () => {
  const snapshot = { ships: [{ name: 'Nox' }], truncated: true, deltaBadge: 'Up to date' };
  const popup = await openPopup({
    tabUrl: 'https://example.com/',
    saved: { [SUMMARY_KEY]: JSON.stringify(snapshot) },
  });
  await popup.click('btn-csv');
  assert.deepEqual(popup.downloads, ['certifleet-fleet.csv']);
  assert.match(popup.status(), /1 cached ship .*50-page scan limit/);
});

test('a changed filter means a new scan before the next export', async () => {
  const filters = [];
  const scan = (options) => {
    filters.push(options.shipsOnly);
    return completeScan('Nox');
  };
  const popup = await openPopup({ scan });
  await popup.click('btn-csv');
  await popup.click('btn-json');
  await popup.click('toggle-ships-only');
  await popup.click('btn-json');
  assert.deepEqual(filters, [true, false]);
  assert.equal(popup.downloads.length, 3);
});

test('opens normally when saved data is damaged', async () => {
  const popup = await openPopup({ saved: { [SUMMARY_KEY]: '{oops' } });
  assert.equal(popup.byId('delta-card').classList.contains('hidden'), true);
  assert.match(popup.status(), /detected/);
});

test('shows ship names as text, never as markup', async () => {
  const popup = await openPopup({ scan: () => completeScan('<img src=x onerror=alert(1)>') });
  await popup.click('btn-sync-web');
  assert.equal(popup.document.querySelector('#roster-list img'), null);
});
