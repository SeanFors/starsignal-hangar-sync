import { ORG_PROFILES } from './org-profiles.js';
import { setOrgProfile } from './popup.js';

const ACTIVE_ORG_KEY = 'command:hangar-sync:active-org';
const DEFAULT_ORG = 'exoastra';

function applyTheme(profile) {
  for (const [name, value] of Object.entries(profile.vars)) {
    document.documentElement.style.setProperty(name, value);
  }
  document.querySelector('.brand-crest').outerHTML = profile.crestSvg;

  const accent = document.createElement('span');
  accent.textContent = profile.titleAccent;
  document.querySelector('.brand-lockup h1').replaceChildren(profile.titlePrefix, accent);
}

function createPortalButton(link) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `cmd-portal-btn${link.secret ? ' secret' : ''}`;
  button.textContent = `${link.label} ↗`;
  button.addEventListener('click', () => void chrome.tabs.create({ url: link.url }));
  return button;
}

function selectOrg(orgId) {
  const profile = ORG_PROFILES[orgId];
  if (!setOrgProfile(profile)) return;

  localStorage.setItem(ACTIVE_ORG_KEY, orgId);
  applyTheme(profile);
  document
    .getElementById('cmd-portal-grid')
    .replaceChildren(...profile.links.map(createPortalButton));
  for (const button of document.querySelectorAll('[data-cmd-org]')) {
    const isActive = button.dataset.cmdOrg === orgId;
    button.classList.toggle('active', isActive);
    button.setAttribute('aria-pressed', String(isActive));
  }
  document.getElementById('cmd-org-note').textContent =
    `Sync target & hangar cache: ${profile.label} (separate org fleet)`;
}

document.getElementById('cmd-org-switcher').addEventListener('click', (event) => {
  const button = event.target.closest('[data-cmd-org]');
  if (button) selectOrg(button.dataset.cmdOrg);
});

const savedOrg = localStorage.getItem(ACTIVE_ORG_KEY);
selectOrg(Object.hasOwn(ORG_PROFILES, savedOrg ?? '') ? savedOrg : DEFAULT_ORG);
