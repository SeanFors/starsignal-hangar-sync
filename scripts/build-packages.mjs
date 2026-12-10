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

function buildTarget({ targetName, manifestOverrides, popupDefaultUrl }) {
  const stageDir = path.join(stagingBase, targetName);
  fs.rmSync(stageDir, { recursive: true, force: true });
  fs.mkdirSync(stageDir, { recursive: true });

  // Copy core extension files
  copyRecursive(path.join(rootDir, 'icons'), path.join(stageDir, 'icons'));
  fs.copyFileSync(path.join(rootDir, 'popup.html'), path.join(stageDir, 'popup.html'));
  let popupJs = fs.readFileSync(path.join(rootDir, 'popup.js'), 'utf8');
  if (popupDefaultUrl) {
    popupJs = popupJs.replace(
      "const DEFAULT_SITE_URL = 'https://www.certifleet.org/fleet';",
      `const DEFAULT_SITE_URL = '${popupDefaultUrl}';`
    );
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
];

for (const t of targets) {
  const out = buildTarget(t);
  console.log(`Built: ${path.relative(rootDir, out)}`);
}

fs.rmSync(stagingBase, { recursive: true, force: true });
