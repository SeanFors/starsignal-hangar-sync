import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

import { BRANDS } from '../scripts/brands.mjs';
import { stageExtension } from '../scripts/build-packages.mjs';
import { completeScan, openPopup, settle } from './popup-page.js';

const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hangar-sync-'));
after(() => fs.rmSync(outDir, { recursive: true, force: true }));

function stage(slug, browser = 'firefox') {
  const dir = path.join(outDir, `${slug}-${browser}`);
  stageExtension(
    BRANDS.find((brand) => brand.slug === slug),
    browser,
    dir,
  );
  // Outside the repository, Node needs telling that these are modules. Browsers don't.
  fs.writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}');
  const read = (file) => fs.readFileSync(path.join(dir, file), 'utf8');
  return { dir, read, manifest: JSON.parse(read('manifest.json')) };
}

test('only the Firefox package carries an add-on id', () => {
  assert.equal(
    stage('certifleet').manifest.browser_specific_settings.gecko.id,
    'hangar-sync@certifleet.org',
  );
  assert.equal(stage('certifleet', 'chrome-brave').manifest.browser_specific_settings, undefined);
});

test('the extension asks only for the RSI hangar and Glass on this computer', () => {
  const { manifest } = stage('certifleet');
  assert.deepEqual(manifest.permissions, ['activeTab', 'scripting']);
  for (const host of manifest.host_permissions) {
    assert.match(
      host,
      /^https:\/\/(www\.)?robertsspaceindustries\.com\/(\*\/)?account\/pledges\*$|^http:\/\/127\.0\.0\.1:47110\/\*$/,
    );
  }
});

test('the Exo Astra package carries no CertiFleet branding', () => {
  const { read, manifest } = stage('exoastra');
  assert.equal(manifest.name, 'Exo Astra · Hangar Sync');
  assert.match(read('popup.html'), /<h1>EXO <span>ASTRA<\/span><\/h1>/);
  assert.match(read('popup.html'), /ea-horizon/);
  for (const file of ['popup.html', 'popup.css', 'lib/brand.js']) {
    assert.doesNotMatch(
      read(file),
      /certifleet|#ff9f1c|#181b20|command-deck|www\.starsignal/i,
      file,
    );
  }
});

test('the Exo Astra package syncs and exports under its own name', async () => {
  const popup = await openPopup({ dir: stage('exoastra').dir });
  await popup.click('btn-sync-web');
  assert.match(popup.tabs[0].url, /^https:\/\/starsignal\.exoastra\.org\/fleet#import=/);
  await popup.click('btn-csv');
  assert.deepEqual(popup.downloads, ['exoastra-fleet.csv']);
});

test('the Command Deck keeps each org apart', async () => {
  const org = (popup, id) => popup.document.querySelector(`[data-cmd-org="${id}"]`);
  let finishScan;
  const popup = await openPopup({
    dir: stage('command').dir,
    scan: () => new Promise((resolve) => (finishScan = resolve)),
  });
  org(popup, 'containmentloss').click();
  assert.equal(popup.byId('target-web-host').textContent, 'starsignal.containmentloss.com');
  await popup.click('btn-reset-url');
  assert.equal(popup.byId('target-web-host').textContent, 'starsignal.containmentloss.com');

  await popup.click('btn-sync-web');
  org(popup, 'certifleet').click();
  finishScan(completeScan('Nox'));
  await settle();
  assert.match(popup.tabs[0].url, /^https:\/\/starsignal\.containmentloss\.com\/fleet#/);

  org(popup, 'certifleet').click();
  assert.equal(org(popup, 'certifleet').getAttribute('aria-pressed'), 'true');
  assert.equal(popup.byId('delta-card').classList.contains('hidden'), true);
});
