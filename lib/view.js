import { computeFleetStats, groupShipsForPreview } from './fleet.js';
import { countOf, formatRelativeTime } from './wording.js';

const STEPS = {
  checking: { step1: '', step2: '', prompt: 'Checking active tab…' },
  'off-rsi': {
    step1: 'active',
    step2: '',
    prompt: 'Open your RSI My Hangar tab to start syncing.',
  },
  'on-rsi': {
    step1: 'done',
    step2: 'active',
    prompt: 'RSI My Hangar ready — sync to web & desktop below.',
  },
  synced: {
    step1: 'done',
    step2: 'done',
    prompt: 'Fleet synced — re-sync anytime after hangar changes.',
  },
};

const WEB_LABELS = { ready: 'Ready', syncing: 'Syncing…', synced: 'Synced ✓' };

const GLASS_LABELS = {
  checking: 'Checking…',
  connected: 'Connected · :47110',
  synced: 'Synced · :47110',
  syncing: 'Pushing…',
  failed: 'Failed — Retry ↻',
  offline: 'Not running · Re-check',
};

const byId = (id) => document.getElementById(id);

function createElement(tag, className, text) {
  const el = document.createElement(tag);
  el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

export function showStatus({ message, tone = 'info' }) {
  byId('status').textContent = message;
  byId('status').className = tone === 'info' ? '' : `status-${tone}`;
}

let progressHideTimer;

export function showProgress(percent, { isScanning = false } = {}) {
  clearTimeout(progressHideTimer);
  byId('scan-progress').classList.remove('hidden');
  byId('scan-progress').setAttribute('aria-valuenow', String(percent));
  byId('scan-progress-fill').style.width = `${percent}%`;
  byId('scan-progress-fill').classList.toggle('is-scanning', isScanning);
}

export function hideProgress() {
  clearTimeout(progressHideTimer);
  byId('scan-progress').classList.add('hidden');
}

/** Fills the bar, then hides it once the person has had time to see it finish. */
export function finishProgress() {
  showProgress(100);
  progressHideTimer = setTimeout(hideProgress, 650);
}

export function showStep(stage) {
  const { step1, step2, prompt } = STEPS[stage];
  byId('step-1').className = `step ${step1}`;
  byId('step-2').className = `step ${step2}`;
  byId('step-1-badge').textContent = step1 === 'done' ? '✓' : '1';
  byId('step-2-badge').textContent = step2 === 'done' ? '✓' : '2';
  byId('step-prompt').textContent = prompt;
}

export function showWebTarget(state, host) {
  byId('target-web').dataset.state = state;
  byId('target-web-host').textContent = host;
  byId('target-web-state').textContent = WEB_LABELS[state];
}

export function showGlassName(glassLabel) {
  byId('target-glass-name').textContent = glassLabel;
  byId('glass-help-text').textContent = `${glassLabel} not running on :47110.`;
}

export function showGlassTarget(state, glassLabel) {
  const isRunning = state === 'connected' || state === 'synced';
  const card = byId('target-glass');
  card.dataset.state = state;
  byId('target-glass-state').textContent = GLASS_LABELS[state];
  if (isRunning) card.title = `Open ${glassLabel}`;
  else if (state === 'failed') card.title = `Retry pushing scanned fleet to ${glassLabel}`;
  else card.title = `Click to re-check ${glassLabel} on :47110`;
  if (isRunning) hideGlassHelp();
}

export function showGlassHelp() {
  byId('glass-help-bar').classList.remove('hidden');
}

function hideGlassHelp() {
  byId('glass-help-bar').classList.add('hidden');
}

export function showShipsOnly(shipsOnly) {
  byId('toggle-ships-only').checked = shipsOnly;
  byId('ships-only-sub').textContent = shipsOnly
    ? 'Skips armor, paints, flair & models'
    : 'Includes gear, paints & flair (exports)';
}

function describeExportSource(isOnHangar, cachedCount) {
  if (isOnHangar) {
    return {
      pill: 'On RSI',
      tone: 'ok',
      hint: 'Exports directly from your active RSI My Hangar tab.',
    };
  }
  if (cachedCount > 0) {
    return {
      pill: `${cachedCount} cached`,
      tone: 'accent',
      hint: `Ready for 1-click export of ${countOf(cachedCount, 'cached ship')} from your last sync.`,
    };
  }
  return {
    pill: 'No cache',
    tone: '',
    hint: 'Sync on RSI My Hangar once to enable offline CSV and JSON exports.',
  };
}

export function showControls({ isBusy, isOnHangar, cachedCount, isCustomSite }) {
  const canExport = !isBusy && (isOnHangar || cachedCount > 0);

  byId('btn-open-rsi').classList.toggle('hidden', isOnHangar);
  byId('btn-sync-web').classList.toggle('hidden', !isOnHangar);
  byId('btn-sync-web').disabled = isBusy || !isOnHangar;
  byId('btn-sync-web').textContent = isBusy ? 'Syncing Hangar…' : 'Sync Hangar Now';
  byId('btn-csv').disabled = !canExport;
  byId('btn-json').disabled = !canExport;
  for (const id of ['btn-sync-web', 'btn-csv', 'btn-json']) {
    byId(id).classList.toggle('is-busy', isBusy);
  }
  // The destination and filter must not change under a sync that is already running.
  for (const id of [
    'target-glass',
    'toggle-ships-only',
    'custom-url-input',
    'btn-save-url',
    'btn-reset-url',
  ]) {
    byId(id).disabled = isBusy;
  }

  const source = describeExportSource(isOnHangar, cachedCount);
  byId('export-pill').className = `inline-pill ${source.tone}`;
  byId('export-pill').textContent = source.pill;
  byId('export-hint').textContent = source.hint;
  byId('custom-url-pill').className = `inline-pill ${isCustomSite ? 'accent' : ''}`;
  byId('custom-url-pill').textContent = isCustomSite ? 'Custom' : 'Default';
}

function createRosterItem(row) {
  const info = createElement('div', 'roster-ship-info');
  const name = createElement('div', 'roster-ship-name', row.name);
  if (row.count > 1) name.append(createElement('span', 'roster-qty', `×${row.count}`));
  info.append(name);
  if (row.customName) {
    info.append(createElement('div', 'roster-custom-name', `“${row.customName}”`));
  }

  const badges = createElement('div', 'roster-badges');
  if (row.insurance) {
    const className = row.insurance === 'LTI' ? 'ship-badge lti' : 'ship-badge';
    badges.append(createElement('span', className, row.insurance));
  }
  if (row.warbond) badges.append(createElement('span', 'ship-badge wb', 'WB'));

  const item = createElement('li', 'roster-item');
  item.append(info);
  if (badges.hasChildNodes()) item.append(badges);
  return item;
}

/** Shows the last scan, or hides the card when there is none. */
export function showSnapshot(snapshot) {
  byId('delta-card').classList.toggle('hidden', !snapshot);
  if (!snapshot) return;

  const { ships, scannedAt, deltaBadge, deltaTone, detailText } = snapshot;
  const stats = computeFleetStats(ships);
  const age = formatRelativeTime(scannedAt);
  byId('snapshot-time').textContent = age ? `Last Sync · ${age}` : 'Last Sync';
  byId('snapshot-delta').textContent = deltaBadge;
  byId('snapshot-delta').className = `delta-badge ${deltaTone === 'ok' ? '' : deltaTone}`;
  byId('kpi-hulls').textContent = String(stats.total);
  byId('kpi-lti').textContent = String(stats.ltiCount);
  byId('kpi-named').textContent = String(stats.namedCount);
  byId('kpi-multi').textContent = String(stats.multiCount);
  byId('delta-detail').textContent = detailText;
  byId('delta-detail').classList.toggle('hidden', !detailText);
  byId('roster-list').replaceChildren(...groupShipsForPreview(ships).map(createRosterItem));
  byId('roster-count-pill').textContent = countOf(stats.total, 'hull');
  byId('roster-details').classList.remove('hidden');
}

export function downloadFile(filename, content, mime) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
