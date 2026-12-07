const ORGS = {
  exoastra: {
    id: 'exoastra',
    label: 'Exo Astra',
    host: 'starsignal.exoastra.org',
    url: 'https://starsignal.exoastra.org/fleet',
    filePrefix: 'exoastra-fleet',
  },
  containmentloss: {
    id: 'containmentloss',
    label: 'Containment Loss',
    host: 'starsignal.containmentloss.com',
    url: 'https://starsignal.containmentloss.com/fleet',
    filePrefix: 'containmentloss-fleet',
  },
};

const RSI_HANGAR_URL = 'https://robertsspaceindustries.com/account/pledges';
const STORAGE_KEY = 'starsignal:hangar-sync:org';

const statusEl = document.getElementById('status');
const btnSyncWeb = document.getElementById('btn-sync-web');
const btnOpenRsi = document.getElementById('btn-open-rsi');
const btnCsv = document.getElementById('btn-csv');
const btnJson = document.getElementById('btn-json');
const orgPill = document.getElementById('org-pill');
const orgSwitch = document.getElementById('org-switch');
const orgButtons = {
  exoastra: document.getElementById('org-exoastra'),
  containmentloss: document.getElementById('org-containmentloss'),
};

let activeOrg = ORGS.exoastra;

function selectOrg(orgId, collapsePicker = true) {
  activeOrg = ORGS[orgId] || ORGS.exoastra;
  document.documentElement.dataset.org = activeOrg.id;
  orgPill.textContent = `${activeOrg.label} ▾`;
  btnSyncWeb.textContent = `Sync to ${activeOrg.host}`;
  Object.entries(orgButtons).forEach(([id, btn]) => {
    btn.classList.toggle('active', id === activeOrg.id);
  });
  if (collapsePicker) {
    orgSwitch.classList.add('hidden');
  }
  try {
    localStorage.setItem(STORAGE_KEY, activeOrg.id);
  } catch {}
}

function setBusy(busy) {
  btnSyncWeb.disabled = busy;
  btnCsv.disabled = busy;
  btnJson.disabled = busy;
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

function isRsiHangarUrl(url) {
  return /^https:\/\/(www\.)?robertsspaceindustries\.com\/([a-z]{2}(-[a-z]{2})?\/)?account\/pledges/i.test(
    String(url || '')
  );
}

async function checkTabState() {
  try {
    const tab = await getActiveTab();
    const onHangar = isRsiHangarUrl(tab?.url);
    btnOpenRsi.classList.toggle('hidden', onHangar);
    btnSyncWeb.classList.toggle('hidden', !onHangar);
    statusEl.textContent = onHangar
      ? 'RSI My Hangar detected — click Sync above.'
      : 'Step 1: Open your RSI My Hangar page, then click this icon again to sync.';
  } catch {
    statusEl.textContent = 'Open robertsspaceindustries.com/account/pledges first.';
  }
}

async function scanActiveHangarTab() {
  const tab = await getActiveTab();
  if (!tab?.id || !isRsiHangarUrl(tab.url)) {
    throw new Error('Please open https://robertsspaceindustries.com/account/pledges first.');
  }

  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    func: async () => {
      const extract = (doc) => {
        const names = new Set();
        doc
          .querySelectorAll('.list-items .item .title, .pledge-name, .js-pledge-name, h3.title')
          .forEach((el) => {
            const t = (el.textContent || '').trim();
            if (t && t.length >= 3) names.add(t);
          });
        return Array.from(names);
      };

      const found = new Set(extract(document));
      let pagesScanned = 1;
      const basePath = window.location.pathname.replace(/\/$/, '');

      for (let page = 1; page <= 30; page++) {
        const resp = await fetch(`${basePath}?page=${page}`, { credentials: 'include' });
        if (!resp.ok) break;
        const html = await resp.text();
        const doc = new DOMParser().parseFromString(html, 'text/html');
        const items = extract(doc);
        if (items.length === 0) break;
        const before = found.size;
        items.forEach((n) => found.add(n));
        pagesScanned = page;
        if (page > 1 && found.size === before) break;
      }

      return { ships: Array.from(found), pagesScanned };
    },
  });

  return result || { ships: [], pagesScanned: 0 };
}

function downloadFile(filename, content, mime) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

orgPill.addEventListener('click', () => {
  orgSwitch.classList.toggle('hidden');
});

orgButtons.exoastra.addEventListener('click', () => selectOrg('exoastra', true));
orgButtons.containmentloss.addEventListener('click', () => selectOrg('containmentloss', true));

btnOpenRsi.addEventListener('click', () => {
  chrome.tabs.create({ url: RSI_HANGAR_URL });
});

btnSyncWeb.addEventListener('click', async () => {
  setBusy(true);
  statusEl.textContent = 'Scanning RSI Hangar pages…';
  try {
    const { ships, pagesScanned } = await scanActiveHangarTab();
    if (ships.length === 0) {
      statusEl.textContent = 'No pledges found — make sure you are signed in to RSI My Hangar.';
      return;
    }
    const b64 = btoa(unescape(encodeURIComponent(JSON.stringify(ships))));
    const url = `${activeOrg.url}#import=${encodeURIComponent(b64)}`;
    chrome.tabs.create({ url });
    statusEl.textContent = `Sent ${ships.length} hangar entries (${pagesScanned} pages) to ${activeOrg.host}!`;
  } catch (err) {
    statusEl.textContent = err.message || 'Scan failed.';
  } finally {
    setBusy(false);
  }
});

btnCsv.addEventListener('click', async () => {
  setBusy(true);
  statusEl.textContent = 'Scanning RSI Hangar pages…';
  try {
    const { ships } = await scanActiveHangarTab();
    const csv = ['ship', ...ships.map((s) => `"${s.replace(/"/g, '""')}"`)].join('\n');
    const filename = `${activeOrg.filePrefix}.csv`;
    downloadFile(filename, csv, 'text/csv;charset=utf-8');
    statusEl.textContent = `Exported ${ships.length} hangar entries to ${filename}`;
  } catch (err) {
    statusEl.textContent = err.message || 'Export failed.';
  } finally {
    setBusy(false);
  }
});

btnJson.addEventListener('click', async () => {
  setBusy(true);
  statusEl.textContent = 'Scanning RSI Hangar pages…';
  try {
    const { ships } = await scanActiveHangarTab();
    const filename = `${activeOrg.filePrefix}.json`;
    downloadFile(
      filename,
      JSON.stringify({ exportedAt: new Date().toISOString(), source: 'rsi-hangar-sync', ships }, null, 2),
      'application/json;charset=utf-8'
    );
    statusEl.textContent = `Exported ${ships.length} hangar entries to ${filename}`;
  } catch (err) {
    statusEl.textContent = err.message || 'Export failed.';
  } finally {
    setBusy(false);
  }
});

try {
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved === 'containmentloss' || saved === 'exoastra') {
    selectOrg(saved, true);
  } else {
    selectOrg('exoastra', false); // First run: show org picker
  }
} catch {
  selectOrg('exoastra', false);
}
checkTabState();
