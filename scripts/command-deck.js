(() => {
  const ACTIVE_ORG_KEY = 'command:hangar-sync:active-org';

  const PROFILES = {
    exoastra: {
      id: 'exoastra',
      label: 'Exo Astra',
      unitTag: 'X0',
      unitTone: 'brass',
      primary: true,
      titlePrefix: 'EXO ',
      titleAccent: 'ASTRA',
      glassLabel: 'Exo Astra Glass',
      fleetUrl: 'https://starsignal.exoastra.org/fleet',
      crestSvg: `<svg class="brand-crest" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" fill="none" aria-hidden="true">
        <defs><clipPath id="ea-horizon-cmd"><circle cx="100" cy="100" r="86"/></clipPath></defs>
        <circle cx="100" cy="100" r="94" fill="#0C1829"/>
        <circle cx="100" cy="100" r="92" fill="none" stroke="#b8913f" stroke-width="8"/>
        <g clip-path="url(#ea-horizon-cmd)"><circle cx="100" cy="232" r="88" fill="#b8913f"/></g>
        <path d="M0 -10 L2.8 -2.8 L10 0 L2.8 2.8 L0 10 L-2.8 2.8 L-10 0 L-2.8 -2.8Z" fill="#efe8d6" transform="translate(100 74) scale(2.1)"/>
      </svg>`,
      vars: {
        '--bg': '#0c1829',
        '--panel': '#132238',
        '--panel-elevated': '#182b46',
        '--panel-hover': '#1d3354',
        '--panel-disabled': '#101e33',
        '--primary-disabled-bg': '#182942',
        '--primary-disabled-ink': '#c2d0e2',
        '--disabled-ink': '#8fa4be',
        '--border': 'rgba(220, 188, 108, 0.16)',
        '--border-interactive': 'rgba(220, 188, 108, 0.34)',
        '--border-disabled': 'rgba(148, 175, 210, 0.18)',
        '--ink': '#f2f5f9',
        '--muted': '#9cb0c9',
        '--accent': '#dcbc6c',
        '--accent-ink': '#0c1829',
        '--accent-soft': 'rgba(220, 188, 108, 0.14)',
        '--accent-border': 'rgba(220, 188, 108, 0.52)',
      },
      links: [
        { label: 'StarSignal Fleet', url: 'https://starsignal.exoastra.org/fleet' },
        { label: 'Ops Hub', url: 'https://starsignal.exoastra.org/ops' },
        { label: 'Exo Astra HQ', url: 'https://exoastra.org' },
        { label: 'Rescue CSAR', url: 'https://rescue.exoastra.org' },
      ],
    },
    containmentloss: {
      id: 'containmentloss',
      label: 'Containment Loss',
      unitTag: 'BREACH',
      unitTone: 'breach',
      primary: true,
      titlePrefix: 'CONTAINMENT ',
      titleAccent: 'LOSS',
      glassLabel: 'Containment Loss Glass',
      fleetUrl: 'https://starsignal.containmentloss.com/fleet',
      crestSvg: `<svg class="brand-crest" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none" aria-hidden="true">
        <circle cx="32" cy="32" r="29" fill="#070809" stroke="#FFD300" stroke-width="3"/>
        <circle cx="32" cy="32" r="5" fill="#FFD300"/>
        <path d="M32 10 A22 22 0 0 1 51 21 L39 28 A8 8 0 0 0 32 24 Z" fill="#FFD300"/>
        <path d="M51 43 A22 22 0 0 1 32 54 L32 40 A8 8 0 0 0 39 36 Z" fill="#FFD300"/>
        <path d="M13 43 A22 22 0 0 1 13 21 L25 28 A8 8 0 0 0 25 36 Z" fill="#FFD300"/>
      </svg>`,
      vars: {
        '--bg': '#070809',
        '--panel': '#111316',
        '--panel-elevated': '#181b20',
        '--panel-hover': '#20242b',
        '--panel-disabled': '#0e1013',
        '--primary-disabled-bg': '#191c21',
        '--primary-disabled-ink': '#cbd5e1',
        '--disabled-ink': '#8b939e',
        '--border': 'rgba(255, 211, 0, 0.16)',
        '--border-interactive': 'rgba(255, 211, 0, 0.36)',
        '--border-disabled': 'rgba(255, 255, 255, 0.14)',
        '--ink': '#f4f4f5',
        '--muted': '#a1a1aa',
        '--accent': '#ffd300',
        '--accent-ink': '#070809',
        '--accent-soft': 'rgba(255, 211, 0, 0.14)',
        '--accent-border': 'rgba(255, 211, 0, 0.54)',
      },
      links: [
        { label: 'StarSignal Fleet', url: 'https://starsignal.containmentloss.com/fleet' },
        { label: 'Ops Hub', url: 'https://starsignal.containmentloss.com/ops' },
        { label: 'CL HQ', url: 'https://www.containmentloss.com' },
        { label: 'BREACH // Outlaw', url: 'https://www.containmentloss.com/breach.html?override', secret: true },
      ],
    },
    certifleet: {
      id: 'certifleet',
      label: 'CertiFleet',
      unitTag: '',
      unitTone: '',
      primary: false,
      titlePrefix: 'CERTI',
      titleAccent: 'FLEET',
      glassLabel: 'CertiFleet Glass',
      fleetUrl: 'https://www.certifleet.org/fleet',
      crestSvg: `<svg class="brand-crest" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none" aria-hidden="true">
        <rect x="2" y="2" width="60" height="60" rx="14" fill="#181B20"/>
        <path d="M32 6L54 16.5V41.5L32 57.5L10 41.5V16.5L32 6Z" fill="#20242B" stroke="#FF9F1C" stroke-width="2.1" stroke-linejoin="round"/>
        <path d="M26 43L32 48.5L38 43" stroke="#FF9F1C" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>
        <circle cx="27.6" cy="27.2" r="2.7" fill="#FF9F1C"/>
        <circle cx="36.4" cy="27.2" r="2.7" fill="#FF9F1C"/>
      </svg>`,
      vars: {
        '--bg': '#181b20',
        '--panel': '#20242b',
        '--panel-elevated': '#262b34',
        '--panel-hover': '#2c323d',
        '--panel-disabled': '#232830',
        '--primary-disabled-bg': '#2b323d',
        '--primary-disabled-ink': '#cbd5e1',
        '--disabled-ink': '#9ca3af',
        '--border': 'rgba(255, 255, 255, 0.12)',
        '--border-interactive': 'rgba(255, 255, 255, 0.28)',
        '--border-disabled': 'rgba(255, 255, 255, 0.16)',
        '--ink': '#f3f4f6',
        '--muted': '#9ca3af',
        '--accent': '#ff9f1c',
        '--accent-ink': '#14161a',
        '--accent-soft': 'rgba(255, 159, 28, 0.14)',
        '--accent-border': 'rgba(255, 159, 28, 0.52)',
      },
      links: [
        { label: 'CertiFleet Fleet', url: 'https://www.certifleet.org/fleet' },
        { label: 'Ops Hub', url: 'https://www.certifleet.org/ops' },
        { label: 'Ships', url: 'https://www.certifleet.org/ships' },
        { label: 'Market', url: 'https://www.certifleet.org/market' },
      ],
    },
  };

  let activeOrg = 'exoastra';
  try {
    const saved = localStorage.getItem(ACTIVE_ORG_KEY);
    if (saved && PROFILES[saved]) activeOrg = saved;
  } catch {}

  function applyTheme(profile) {
    const root = document.documentElement;
    for (const [k, v] of Object.entries(profile.vars)) {
      root.style.setProperty(k, v);
    }
    const brandWrap = document.querySelector('.brand-wrap');
    if (brandWrap) {
      const oldCrest = brandWrap.querySelector('.brand-crest');
      if (oldCrest) oldCrest.outerHTML = profile.crestSvg;
    }
    const h1 = document.querySelector('.brand-lockup h1');
    if (h1) {
      h1.textContent = '';
      h1.append(document.createTextNode(profile.titlePrefix));
      const span = document.createElement('span');
      span.textContent = profile.titleAccent;
      h1.append(span);
    }
  }

  function renderPortals(profile) {
    const grid = document.getElementById('cmd-portal-grid');
    if (!grid) return;
    grid.innerHTML = '';
    for (const link of profile.links) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `cmd-portal-btn${link.secret ? ' secret' : ''}`;
      btn.textContent = `${link.label} ↗`;
      btn.addEventListener('click', () => {
        chrome.tabs.create({ url: link.url });
      });
      grid.appendChild(btn);
    }
  }

  function selectOrg(orgId, host) {
    const profile = PROFILES[orgId] || PROFILES.exoastra;
    activeOrg = profile.id;
    try {
      localStorage.setItem(ACTIVE_ORG_KEY, activeOrg);
    } catch {}
    applyTheme(profile);
    renderPortals(profile);

    document.querySelectorAll('[data-cmd-org]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.cmdOrg === activeOrg);
    });

    const acctNote = document.getElementById('cmd-org-note');
    if (acctNote) {
      acctNote.textContent = `Sync target & hangar cache: ${profile.label} (separate org fleet)`;
    }

    if (host && typeof host.setOrgProfile === 'function') {
      host.setOrgProfile(profile);
    }
  }

  function mountCommandDeck(host) {
    const switcher = document.getElementById('cmd-org-switcher');
    if (switcher) {
      switcher.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-cmd-org]');
        if (!btn) return;
        selectOrg(btn.dataset.cmdOrg, host);
      });
    }
    selectOrg(activeOrg, host);
  }

  if (window.__hangarSyncHost) {
    mountCommandDeck(window.__hangarSyncHost);
  } else {
    window.__onHangarSyncHostReady = mountCommandDeck;
  }
})();
