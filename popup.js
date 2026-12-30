import { BRAND } from './lib/brand.js';
import { resolveOrgIdForTarget, resolveTargetSite, validateCustomUrl } from './lib/destination.js';
import { buildCsvContent, buildJsonContent, encodeImportPayload } from './lib/export.js';
import { computeHangarDelta } from './lib/fleet.js';
import { initGamepadNavigation } from './lib/gamepad.js';
import { GLASS_URL, probeGlass, pushFleetToGlass, selectGlassOrg } from './lib/glass.js';
import { injectedHangarScanner } from './lib/scanner.js';
import * as store from './lib/store.js';
import * as view from './lib/view.js';
import {
  countOf,
  describeExport,
  describeGlassRetry,
  describeScanProblem,
  describeSync,
} from './lib/wording.js';

const RSI_HANGAR_URL = 'https://robertsspaceindustries.com/account/pledges';
const RSI_HANGAR_PATTERN =
  /^https:\/\/(www\.)?robertsspaceindustries\.com\/([a-z]{2}(-[a-z]{2})?\/)?account\/pledges/i;

const customUrlInput = document.getElementById('custom-url-input');

let isBusy = false;
let isScanning = false;
let isOnHangar = false;
let shipsOnly = store.loadShipsOnly();
/** @type {'checking' | 'connected' | 'synced' | 'syncing' | 'failed' | 'offline'} */
let glassState = 'checking';
/** The org chosen in the Command Deck build. Other builds have no profile. */
let orgProfile = null;
let targetSite = resolveTargetSite(store.loadCustomUrl());
/** The last scan: { ships, scannedAt, truncated, deltaBadge, deltaTone, detailText } */
let snapshot = null;
/** Whether `snapshot` was scanned since the popup opened, with the current filter and org. */
let isSnapshotFresh = false;

const getActiveOrgId = () => orgProfile?.id ?? resolveOrgIdForTarget(targetSite);

function refreshControls() {
  view.showControls({
    isBusy,
    isOnHangar,
    cachedCount: snapshot?.ships.length ?? 0,
    isCustomSite: targetSite.isCustom,
  });
}

function setGlassState(state) {
  glassState = state;
  view.showGlassTarget(state, BRAND.glassLabel);
}

/** Runs one job at a time, and shows the person anything that goes wrong in it. */
async function runExclusive(job) {
  if (isBusy) return;
  isBusy = true;
  refreshControls();
  try {
    await job();
  } catch (error) {
    view.hideProgress();
    view.showStatus({
      message: error.message || 'Something went wrong. Try again.',
      tone: 'error',
    });
  } finally {
    isBusy = false;
    refreshControls();
  }
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function checkActiveTab() {
  try {
    isOnHangar = RSI_HANGAR_PATTERN.test((await getActiveTab())?.url ?? '');
  } catch {
    isOnHangar = false;
  }
  view.showStep(isOnHangar ? 'on-rsi' : 'off-rsi');
  view.showStatus({
    message: isOnHangar
      ? 'RSI My Hangar detected — click Sync Hangar Now.'
      : 'Open your RSI My Hangar tab first, then click this icon again to sync.',
  });
  refreshControls();
}

function saveSnapshot(ships, truncated) {
  snapshot = {
    ...computeHangarDelta(ships, store.loadPreviousNames(orgProfile?.id)),
    ships,
    truncated,
    scannedAt: new Date().toISOString(),
  };
  isSnapshotFresh = true;
  store.saveScan(orgProfile?.id, snapshot);
  view.showSnapshot(snapshot);
}

/** Scans the open hangar tab. Returns null, having told the person why, if there is no fleet. */
async function scanHangar() {
  const tab = await getActiveTab();
  if (!tab?.id || !RSI_HANGAR_PATTERN.test(tab.url ?? '')) {
    throw new Error(`Please open ${RSI_HANGAR_URL} first.`);
  }

  isScanning = true;
  view.showProgress(12, { isScanning: true });
  view.showStatus({ message: 'Scanning page 1…' });
  let scan;
  try {
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: injectedHangarScanner,
      args: [{ shipsOnly }],
    });
    scan = injection?.result;
  } finally {
    isScanning = false;
  }
  // The browser reports an error inside the tab as a missing result.
  if (!scan) throw new Error('The scan failed. Reload My Hangar and try again.');

  const problem = describeScanProblem(scan);
  if (problem) {
    view.hideProgress();
    view.showStatus(problem);
    return null;
  }
  saveSnapshot(scan.ships, scan.truncated);
  return scan;
}

function showScanProgress(message) {
  if (!isScanning || message?.type !== 'hangar-scan-progress') return;
  // The page count isn't known up front, so the bar slows as it nears the end of its range.
  const percent = 16 + Math.round(66 * (1 - Math.exp(-message.page / 4)));
  view.showProgress(percent, { isScanning: true });
  view.showStatus({
    message: `Scanning page ${message.page}… · ${countOf(message.shipsFound, 'hull')} found`,
  });
}

/** Sends the fleet to Glass if it is running. */
async function syncGlass(ships) {
  await glassProbe;
  if (glassState !== 'connected' && glassState !== 'synced') return 'skipped';

  setGlassState('syncing');
  view.showProgress(88);
  view.showStatus({ message: `Pushing ${countOf(ships.length, 'hull')} to ${BRAND.glassLabel}…` });
  const pushed = await pushFleetToGlass(ships, getActiveOrgId());
  setGlassState(pushed ? 'synced' : 'failed');
  if (!pushed) view.showGlassHelp();
  return glassState;
}

async function syncHangar() {
  view.showWebTarget('syncing', targetSite.host);
  try {
    const scan = await scanHangar();
    if (!scan) {
      view.showWebTarget('ready', targetSite.host);
      return;
    }
    const { ships, pagesScanned, truncated } = scan;
    const glass = await syncGlass(ships);
    const outcome = describeSync({
      shipCount: ships.length,
      pagesScanned,
      truncated,
      host: targetSite.host,
      glassLabel: BRAND.glassLabel,
      glass,
    });

    // Bringing the new tab to the front closes this popup, so show the outcome first, and open the
    // tab behind it when there is a warning to read.
    view.showWebTarget('synced', targetSite.host);
    view.showStep('synced');
    view.finishProgress();
    view.showStatus(outcome);
    await chrome.tabs.create({
      url: `${targetSite.url}${encodeImportPayload(ships)}`,
      active: outcome.tone === 'ok',
    });
  } catch (error) {
    view.showWebTarget('ready', targetSite.host);
    view.showStep('on-rsi');
    throw error;
  }
}

async function exportFleet({ extension, mime, build }) {
  const fromCache = !isOnHangar;
  if (isOnHangar && !isSnapshotFresh) {
    if (!(await scanHangar())) return;
    view.finishProgress();
  }
  if (!snapshot) return;

  const { ships, truncated } = snapshot;
  const filename = `${targetSite.filePrefix}.${extension}`;
  view.downloadFile(filename, build(ships), mime);
  view.showStatus(
    describeExport({ shipCount: ships.length, filename, truncated: Boolean(truncated), fromCache }),
  );
}

const exportCsv = () =>
  exportFleet({ extension: 'csv', mime: 'text/csv;charset=utf-8', build: buildCsvContent });

const exportJson = () =>
  exportFleet({
    extension: 'json',
    mime: 'application/json;charset=utf-8',
    build: (ships) =>
      buildJsonContent(ships, {
        exportedAt: new Date().toISOString(),
        source: BRAND.exportSourceId,
        version: chrome.runtime.getManifest().version,
      }),
  });

async function checkGlass() {
  setGlassState('checking');
  setGlassState((await probeGlass()) ? 'connected' : 'offline');
}

async function recheckGlass() {
  view.showStatus({ message: `Checking ${BRAND.glassLabel} on :47110…` });
  await checkGlass();
  if (glassState === 'connected') {
    view.showStatus({ message: `${BRAND.glassLabel} connected on :47110.`, tone: 'ok' });
    return;
  }
  view.showGlassHelp();
  view.showStatus({
    message: `${BRAND.glassLabel} is not running on :47110 — web sync still works normally.`,
  });
}

async function retryGlass() {
  const { ships, truncated } = snapshot;
  setGlassState('syncing');
  view.showProgress(60, { isScanning: true });
  view.showStatus({ message: `Retrying ${BRAND.glassLabel} sync…` });
  const pushed = await pushFleetToGlass(ships, getActiveOrgId());
  setGlassState(pushed ? 'synced' : 'failed');
  if (pushed) {
    view.finishProgress();
  } else {
    view.hideProgress();
    view.showGlassHelp();
  }
  view.showStatus(
    describeGlassRetry({
      shipCount: ships.length,
      truncated: Boolean(truncated),
      glassLabel: BRAND.glassLabel,
      pushed,
    }),
  );
}

function onGlassClick() {
  if (glassState === 'connected' || glassState === 'synced') {
    void chrome.tabs.create({
      url: `${GLASS_URL}/?skin=${encodeURIComponent(getActiveOrgId())}`,
    });
    return;
  }
  void runExclusive(glassState === 'failed' && snapshot ? retryGlass : recheckGlass);
}

function setCustomUrl(rawUrl) {
  if (isBusy) return;
  const checked = validateCustomUrl(rawUrl);
  if (!checked.valid) {
    view.showStatus({ message: checked.error, tone: 'error' });
    customUrlInput.focus();
    return;
  }
  store.saveCustomUrl(checked.url);
  customUrlInput.value = checked.url;
  targetSite = resolveTargetSite(checked.url, orgProfile?.fleetUrl);
  view.showWebTarget('ready', targetSite.host);
  refreshControls();
  view.showStatus({
    message: `${checked.url ? 'Destination set' : 'Reset destination'} to ${targetSite.host}.`,
    tone: 'ok',
  });
}

function setShipsOnly(value) {
  shipsOnly = value;
  isSnapshotFresh = false;
  store.saveShipsOnly(shipsOnly);
  view.showShipsOnly(shipsOnly);
  view.showStatus({
    message: shipsOnly
      ? 'Ships & vehicles only enabled — armor, paints, flair & models will be skipped on next sync.'
      : 'Full hangar mode enabled — cosmetics, armor & flair will be included in exports.',
  });
}

function loadSnapshot() {
  const saved = store.loadSnapshot(orgProfile?.id);
  snapshot = Array.isArray(saved?.ships) && saved.ships.length > 0 ? saved : null;
  isSnapshotFresh = false;
  view.showSnapshot(snapshot);
  refreshControls();
}

/**
 * Points the popup at one org's fleet page and saved scan. The Command Deck build calls this.
 * @returns {boolean} false while a sync is running, because it must finish where it started.
 */
export function setOrgProfile(profile) {
  if (isBusy) return false;
  orgProfile = profile;
  targetSite = resolveTargetSite(store.loadCustomUrl(), profile.fleetUrl);
  view.showGlassName(profile.glassLabel);
  view.showWebTarget('ready', targetSite.host);
  loadSnapshot();
  if (glassState === 'connected' || glassState === 'synced') void selectGlassOrg(profile.id);
  return true;
}

document.getElementById('ext-version').textContent = `v${chrome.runtime.getManifest().version}`;
customUrlInput.value = store.loadCustomUrl();
view.showGlassName(BRAND.glassLabel);
view.showShipsOnly(shipsOnly);
view.showWebTarget('ready', targetSite.host);
view.showStep('checking');
loadSnapshot();

const onClick = (id, handler) => document.getElementById(id).addEventListener('click', handler);
onClick('btn-open-rsi', () => void chrome.tabs.create({ url: RSI_HANGAR_URL }));
onClick('btn-get-glass', () => void chrome.tabs.create({ url: `${targetSite.origin}/glass` }));
onClick('btn-sync-web', () => void runExclusive(syncHangar));
onClick('btn-csv', () => void runExclusive(exportCsv));
onClick('btn-json', () => void runExclusive(exportJson));
onClick('target-glass', onGlassClick);
onClick('btn-save-url', () => setCustomUrl(customUrlInput.value));
onClick('btn-reset-url', () => setCustomUrl(''));
customUrlInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') setCustomUrl(customUrlInput.value);
});
document
  .getElementById('toggle-ships-only')
  .addEventListener('change', (event) => setShipsOnly(event.target.checked));
chrome.runtime.onMessage.addListener(showScanProgress);

const glassProbe = checkGlass();
void checkActiveTab();
initGamepadNavigation();
