import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const distDir = path.join(rootDir, 'dist');
const stagingBase = path.join(distDir, '.staging');

const baseManifest = JSON.parse(fs.readFileSync(path.join(rootDir, 'manifest.json'), 'utf8'));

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

function buildTarget({ targetName, manifestOverrides, popupDefaultUrl, brandTheme }) {
  const stageDir = path.join(stagingBase, targetName);
  fs.rmSync(stageDir, { recursive: true, force: true });
  fs.mkdirSync(stageDir, { recursive: true });

  // Copy core extension files
  copyRecursive(path.join(rootDir, 'icons'), path.join(stageDir, 'icons'));
  let popupHtml = fs.readFileSync(path.join(rootDir, 'popup.html'), 'utf8');
  if (brandTheme === 'exoastra') {
    popupHtml = popupHtml
      .replace('<title>CertiFleet · Hangar Sync</title>', '<title>Exo Astra · Hangar Sync</title>')
      .replace('--bg: #181b20;', '--bg: #0c1829;')
      .replace('--panel: #20242b;', '--panel: #132238;')
      .replace('--accent: #ff9f1c;', '--accent: #dcbc6c;')
      .replace('--accent-ink: #14161a;', '--accent-ink: #0c1829;')
      .replace('<h1>CERTI<span>FLEET</span></h1>', '<h1>EXO <span>ASTRA</span></h1>')
      .replaceAll('certifleet.org', 'starsignal.exoastra.org')
      .replaceAll('CertiFleet Glass', 'Exo Astra SignalGlass');
  }
  fs.writeFileSync(path.join(stageDir, 'popup.html'), popupHtml, 'utf8');

  let popupJs = fs.readFileSync(path.join(rootDir, 'popup.js'), 'utf8');
  if (popupDefaultUrl) {
    popupJs = popupJs
      .replace(
        "const DEFAULT_SITE_URL = 'https://www.certifleet.org/fleet';",
        `const DEFAULT_SITE_URL = '${popupDefaultUrl}';`
      )
      .replaceAll('certifleet.org', new URL(popupDefaultUrl).host);
  }
  fs.writeFileSync(path.join(stageDir, 'popup.js'), popupJs, 'utf8');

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
    popupDefaultUrl: 'https://starsignal.exoastra.org/fleet',
    manifestOverrides: {
      name: 'Exo Astra · Hangar Sync',
      description: 'Privately sync your Star Citizen RSI Hangar to starsignal.exoastra.org and SignalGlass, or export CSV/JSON.',
      action: { ...baseManifest.action, default_title: 'Exo Astra · Hangar Sync' },
    },
  },
  {
    targetName: 'exoastra-hangar-sync-firefox',
    brandTheme: 'exoastra',
    popupDefaultUrl: 'https://starsignal.exoastra.org/fleet',
    manifestOverrides: {
      name: 'Exo Astra · Hangar Sync',
      description: 'Privately sync your Star Citizen RSI Hangar to starsignal.exoastra.org and SignalGlass, or export CSV/JSON.',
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
