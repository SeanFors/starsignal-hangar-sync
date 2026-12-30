import { JSDOM } from 'jsdom';

import { injectedHangarScanner } from '../lib/scanner.js';

const item = ({ title, kind, customName }) => `
  <div class="item">
    <div class="title">${title}</div>
    ${kind ? `<div class="kind">${kind}</div>` : ''}
    ${customName ? `<div class="custom-name-text">${customName}</div>` : ''}
  </div>`;

/** One pledge, marked up the way RSI's My Hangar page does it. */
export const pledge = ({ id = '', title, items = [], extras = '' }) => `
  <li>
    ${id ? `<input class="js-pledge-id" value="${id}">` : ''}
    <div class="wrapper-col">
      <div class="title-col"><h3>${title}</h3></div>
      <div class="items">${items.map(item).join('')}</div>
      <div class="also-contains">${extras}</div>
    </div>
  </li>`;

export const shipPledge = (id, name) =>
  pledge({
    id,
    title: `Standalone Ships - ${name}`,
    items: [{ title: name, kind: 'Ship' }],
    extras: 'Lifetime Insurance',
  });

export const hangarPage = (...pledges) =>
  `<body><a href="/signout">Sign out</a><ul class="list-items">${pledges.join('')}</ul></body>`;

export const EMPTY_PAGE = hangarPage('<div class="empty">You have no pledges</div>');
export const SIGN_IN_PAGE = '<title>Sign in</title><body><input type="password"></body>';

/** A server answer: page HTML, a bare status code, or 'offline' for a connection that drops. */
function respond(answer, url) {
  if (answer === 'offline') return Promise.reject(new TypeError('Failed to fetch'));
  const status = typeof answer === 'number' ? answer : 200;
  const text = typeof answer === 'number' ? '' : answer;
  return Promise.resolve({ ok: status === 200, status, url, text: () => Promise.resolve(text) });
}

/**
 * Runs the scanner as the browser does: from its source text, inside the tab.
 * `answers` maps a page number to one answer, or to a list of answers for successive attempts.
 */
export async function scan(openPage, { answers = {}, search = '', ...options } = {}) {
  const origin = 'https://robertsspaceindustries.com';
  const { window } = new JSDOM(openPage, {
    url: `${origin}/account/pledges${search}`,
    runScripts: 'outside-only',
  });
  const requests = [];
  const progress = [];
  window.fetch = (path) => {
    const page = Number(new URL(path, origin).searchParams.get('page'));
    const attempt = requests.filter((requested) => requested === page).length;
    requests.push(page);
    const answer = [answers[page] ?? EMPTY_PAGE].flat();
    return respond(answer[Math.min(attempt, answer.length - 1)], origin + path);
  };
  window.chrome = {
    runtime: {
      sendMessage: (message) => {
        progress.push(message);
        return Promise.resolve();
      },
    },
  };
  const args = JSON.stringify({ retryDelayMs: 0, ...options });
  const result = await window.eval(`(${injectedHangarScanner})(${args})`);
  window.close();
  return { result: JSON.parse(JSON.stringify(result)), requests, progress };
}
