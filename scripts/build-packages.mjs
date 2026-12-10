import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');
const stagingBase = path.join(distDir, '.staging');

const baseManifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'manifest.json'), 'utf8'));

const EXOASTRA_THEME_BLOCK = `/* BRAND_THEME_START */
        --bg: #0c1829;
        --panel: #132238;
        --panel-elevated: #182b46;
        --panel-hover: #1d3354;
        --panel-disabled: #101e33;
        --primary-disabled-bg: #182942;
        --primary-disabled-ink: #c2d0e2;
        --disabled-ink: #8fa4be;
        --border: rgba(220, 188, 108, 0.16);
        --border-interactive: rgba(220, 188, 108, 0.34);
        --border-disabled: rgba(148, 175, 210, 0.18);
        --ink: #f2f5f9;
        --muted: #9cb0c9;
        --accent: #dcbc6c;
        --accent-ink: #0c1829;
        --accent-soft: rgba(220, 188, 108, 0.14);
        --accent-border: rgba(220, 188, 108, 0.52);
        --ok: #34d399;
        --ok-bg: rgba(52, 211, 153, 0.12);
        --ok-border: rgba(52, 211, 153, 0.42);
        --ok-ink: #a7f3d0;
        --warn: #e9c46a;
        --warn-bg: #242119;
        --warn-hover-bg: #302b1e;
        --warn-border: rgba(233, 196, 106, 0.52);
        --warn-ink: #f5df9c;
        --error: #f87171;
        --error-bg: #281b26;
        --error-border: rgba(248, 113, 113, 0.52);
        --error-ink: #fca5a5;
        /* BRAND_THEME_END */`;

// Authentic Exo Astra brass Horizon-Star SVG crest (matches exoastra-site/public/favicon.svg)
const EXOASTRA_CREST_BLOCK = `<!-- BRAND_CREST_START -->
        <svg class="brand-crest" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" fill="none" aria-hidden="true">
          <defs><clipPath id="ea-horizon-cs"><circle cx="100" cy="100" r="86"/></clipPath></defs>
          <circle cx="100" cy="100" r="94" fill="#0C1829"/>
          <circle cx="100" cy="100" r="92" fill="none" stroke="#b8913f" stroke-width="8"/>
          <g clip-path="url(#ea-horizon-cs)"><circle cx="100" cy="232" r="88" fill="#b8913f"/></g>
          <path d="M0 -10 L2.8 -2.8 L10 0 L2.8 2.8 L0 10 L-2.8 2.8 L-10 0 L-2.8 -2.8Z" fill="#efe8d6" transform="translate(100 74) scale(2.1)"/>
        </svg>
        <!-- BRAND_CREST_END -->`;

function copyRecursive(src, dest) {
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      copyRecursive(path.join(src, entry), path.join(dest, entry));
    }
  } else {
    fs.copyFileSync(src, dest);
  }
}

function replaceBrandUrls(content, targetFleetUrl) {
  const parsed = new URL(targetFleetUrl);
  const targetOrigin = parsed.origin;
  const targetHost = parsed.host;
  return content
    .replaceAll('https://www.certifleet.org/fleet', targetFleetUrl)
    .replaceAll('https://certifleet.org/fleet', targetFleetUrl)
    .replaceAll('https://www.certifleet.org', targetOrigin)
    .replaceAll('https://certifleet.org', targetOrigin)
    .replaceAll('certifleet.org', targetHost);
}

function assertCleanExoAstraBuild(targetName, popupHtml, popupJs) {
  const checks = [
    ['www.starsignal.exoastra.org', popupHtml, 'popup.html'],
    ['www.starsignal.exoastra.org', popupJs, 'popup.js'],
    ['CertiFleet Glass', popupHtml, 'popup.html'],
    ['CertiFleet Glass', popupJs, 'popup.js'],
    ['#ff9f1c', popupHtml.toLowerCase(), 'popup.html'],
    ['#181b20', popupHtml.toLowerCase(), 'popup.html'],
    ['#20242b', popupHtml.toLowerCase(), 'popup.html'],
  ];
  for (const [needle, haystack, file] of checks) {
    if (haystack.includes(needle)) {
      throw new Error(`[${targetName}] Brand leak detected in ${file}: found "${needle}"`);
    }
  }
  if (!popupHtml.includes('<h1>EXO <span>ASTRA</span></h1>')) {
    throw new Error(`[${targetName}] Missing Exo Astra header lockup in popup.html`);
  }
  if (!popupHtml.includes('id="ea-horizon-cs"')) {
    throw new Error(`[${targetName}] Missing Exo Astra brass Horizon-Star crest in popup.html`);
  }
  if (!popupJs.includes("const GLASS_LABEL = 'Exo Astra Glass';")) {
    throw new Error(`[${targetName}] Missing Exo Astra GLASS_LABEL in popup.js`);
  }
}

function buildTarget({ targetName, manifestOverrides, popupDefaultUrl, brandTheme, glassLabel }) {
  const stageDir = path.join(stagingBase, targetName);
  fs.rmSync(stageDir, { recursive: true, force: true });
  fs.mkdirSync(stageDir, { recursive: true });

  // Copy core extension files
  copyRecursive(path.join(rootDir, 'icons'), path.join(stageDir, 'icons'));

  let popupHtml = fs.readFileSync(path.join(rootDir, 'popup.html'), 'utf8');
  if (brandTheme === 'exoastra') {
    const targetGlass = glassLabel || 'Exo Astra Glass';
    popupHtml = popupHtml
      .replace(/\/\* BRAND_THEME_START \*\/[\s\S]*?\/\* BRAND_THEME_END \*\//, EXOASTRA_THEME_BLOCK)
      .replace(/<!-- BRAND_CREST_START -->[\s\S]*?<!-- BRAND_CREST_END -->/, EXOASTRA_CREST_BLOCK)
      .replace('<title>CertiFleet · Hangar Sync</title>', '<title>Exo Astra · Hangar Sync</title>')
      .replace('<h1>CERTI<span>FLEET</span></h1>', '<h1>EXO <span>ASTRA</span></h1>')
      .replaceAll('CertiFleet Glass', targetGlass);
    if (popupDefaultUrl) {
      popupHtml = replaceBrandUrls(popupHtml, popupDefaultUrl);
    }
  }
  fs.writeFileSync(path.join(stageDir, 'popup.html'), popupHtml, 'utf8');

  let popupJs = fs.readFileSync(path.join(rootDir, 'popup.js'), 'utf8');
  if (brandTheme === 'exoastra') {
    const targetGlass = glassLabel || 'Exo Astra Glass';
    popupJs = popupJs
      .replace("const GLASS_LABEL = 'CertiFleet Glass';", `const GLASS_LABEL = '${targetGlass}';`)
      .replace("const EXPORT_SOURCE_ID = 'certifleet-hangar-sync';", "const EXPORT_SOURCE_ID = 'exoastra-hangar-sync';")
      .replaceAll('CertiFleet Glass', targetGlass);
  }
  if (popupDefaultUrl) {
    popupJs = replaceBrandUrls(popupJs, popupDefaultUrl);
  }
  fs.writeFileSync(path.join(stageDir, 'popup.js'), popupJs, 'utf8');

  if (brandTheme === 'exoastra') {
    assertCleanExoAstraBuild(targetName, popupHtml, popupJs);
  }

  const manifest = { ...baseManifest, ...manifestOverrides };
  fs.writeFileSync(path.join(stageDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

  const zipPath = path.join(distDir, `${targetName}.zip`);
  fs.rmSync(zipPath, { force: true });
  execFileSync('zip', ['-r', '-q', zipPath, '.'], { cwd: stageDir });
  return zipPath;
}

fs.mkdirSync(distDir, { recursive: true });

const targets = [
  {
    targetName: 'certifleet-hangar-sync-chrome-brave',
    manifestOverrides: {},
  },
  {
    targetName: 'certifleet-hangar-sync-firefox',
    manifestOverrides: {
      browser_specific_settings: {
        gecko: {
          id: 'hangar-sync@certifleet.org',
          strict_min_version: '109.0',
        },
      },
    },
  },
  {
    targetName: 'exoastra-hangar-sync-chrome-brave',
    brandTheme: 'exoastra',
    glassLabel: 'Exo Astra Glass',
    popupDefaultUrl: 'https://starsignal.exoastra.org/fleet',
    manifestOverrides: {
      name: 'Exo Astra · Hangar Sync',
      description: 'Privately sync your Star Citizen RSI Hangar to starsignal.exoastra.org and Exo Astra Glass, or export CSV/JSON.',
      action: { ...baseManifest.action, default_title: 'Exo Astra · Hangar Sync' },
    },
  },
  {
    targetName: 'exoastra-hangar-sync-firefox',
    brandTheme: 'exoastra',
    glassLabel: 'Exo Astra Glass',
    popupDefaultUrl: 'https://starsignal.exoastra.org/fleet',
    manifestOverrides: {
      name: 'Exo Astra · Hangar Sync',
      description: 'Privately sync your Star Citizen RSI Hangar to starsignal.exoastra.org and Exo Astra Glass, or export CSV/JSON.',
      action: { ...baseManifest.action, default_title: 'Exo Astra · Hangar Sync' },
      browser_specific_settings: {
        gecko: {
          id: 'hangar-sync@exoastra.org',
          strict_min_version: '109.0',
        },
      },
    },
  },
];

for (const t of targets) {
  const out = buildTarget(t);
  console.log(`Built: ${path.relative(rootDir, out)}`);
}

fs.rmSync(stagingBase, { recursive: true, force: true });
