import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { JSDOM } from 'jsdom';

const HANGAR_URL = 'https://robertsspaceindustries.com/en/account/pledges';

export const completeScan = (...names) => ({
  status: 'complete',
  ships: names.map((name, index) => ({ name, instanceId: `rsi:${index}:0` })),
  pagesScanned: 1,
  totalBlocks: names.length,
  truncated: false,
});

export const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

let popupCount = 0;

/** Opens an extension folder's popup with a stand-in browser, and records what it asks for. */
export async function openPopup({
  dir = path.dirname(import.meta.dirname),
  tabUrl = HANGAR_URL,
  scan = () => completeScan('Aegis Gladius'),
  glass = () => Promise.reject(new TypeError('refused')),
  saved = {},
  createTab = () => Promise.resolve(),
} = {}) {
  const html = fs.readFileSync(path.join(dir, 'popup.html'), 'utf8');
  const { window } = new JSDOM(html, { url: 'https://popup.test/', pretendToBeVisual: true });
  for (const [key, value] of Object.entries(saved)) window.localStorage.setItem(key, value);

  const tabs = [];
  const glassRequests = [];
  const downloads = [];
  window.HTMLAnchorElement.prototype.click = function click() {
    downloads.push(this.download);
  };
  window.navigator.getGamepads = () => [];

  const chrome = {
    runtime: {
      getManifest: () => ({ version: '9.9.9' }),
      onMessage: { addListener: () => {} },
    },
    tabs: {
      query: () => Promise.resolve([{ id: 1, url: tabUrl }]),
      create: (tab) => {
        tabs.push(tab);
        return createTab(tab);
      },
    },
    scripting: { executeScript: async (call) => [{ result: await scan(...call.args) }] },
  };
  const fetch = (url, init = {}) => {
    glassRequests.push({ path: new URL(url).pathname, body: init.body && JSON.parse(init.body) });
    return glass(url);
  };
  const { document, localStorage, navigator } = window;
  for (const [name, value] of Object.entries({
    window,
    document,
    localStorage,
    navigator,
    chrome,
    fetch,
  })) {
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  }

  // The query gives each popup its own module state, as reopening it does.
  const entry = document.querySelector('script').getAttribute('src');
  await import(`${pathToFileURL(path.join(dir, entry))}?popup=${popupCount++}`);
  await settle();

  const byId = (id) => document.getElementById(id);
  return {
    document,
    byId,
    localStorage,
    tabs,
    glassRequests,
    downloads,
    status: () => byId('status').textContent,
    click: async (id) => {
      byId(id).click();
      await settle();
    },
  };
}
