import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { BRANDS } from './brands.mjs';

const SCRIPTS_DIR = import.meta.dirname;
const ROOT_DIR = path.dirname(SCRIPTS_DIR);
const FIREFOX_MIN_VERSION = '109.0';
const BROWSERS = ['chrome-brave', 'firefox'];

const readSource = (file) => fs.readFileSync(path.join(ROOT_DIR, file), 'utf8');

/** Replaces text that must be there, so a renamed marker fails the build and not the branding. */
function replaceRequired(content, search, replacement) {
  const found = typeof search === 'string' ? content.includes(search) : search.test(content);
  if (!found) throw new Error(`Build marker not found: ${search}`);
  return content.replace(search, () => replacement);
}

function brandCss(css, { look }) {
  if (!look) return css;
  const variables = Object.entries(look.theme).map(([name, value]) => `  ${name}: ${value};\n`);
  return replaceRequired(
    css,
    /\/\* BRAND_THEME_START \*\/[\s\S]*?\/\* BRAND_THEME_END \*\/\n/,
    variables.join('').trimStart(),
  );
}

function brandHtml(html, { look, name, config }) {
  if (!look) return html;
  const { origin, host } = new URL(config.fleetUrl);
  return [
    [/<!-- BRAND_CREST_START -->[\s\S]*?<!-- BRAND_CREST_END -->/, look.crestSvg],
    [/<title>.*<\/title>/, `<title>${name}</title>`],
    [/<h1>.*<\/h1>/, `<h1>${look.heading}</h1>`],
  ]
    .reduce((page, [search, replacement]) => replaceRequired(page, search, replacement), html)
    .replaceAll('CertiFleet Glass', config.glassLabel)
    .replaceAll('https://www.certifleet.org', origin)
    .replaceAll('certifleet.org', host);
}

function addCommandDeck(stageDir) {
  const append = (file, extra) => fs.appendFileSync(path.join(stageDir, file), extra);
  append('popup.css', `\n${readSource('scripts/command-deck.css')}`);

  const popupPath = path.join(stageDir, 'popup.html');
  let html = fs.readFileSync(popupPath, 'utf8');
  const header = '    </header>\n';
  const script = '<script type="module" src="popup.js"></script>';
  html = replaceRequired(html, header, `${header}\n${readSource('scripts/command-deck.html')}`);
  html = replaceRequired(html, script, script.replace('popup.js', 'command-deck.js'));
  fs.writeFileSync(popupPath, html);

  for (const file of ['command-deck.js', 'org-profiles.js']) {
    fs.copyFileSync(path.join(SCRIPTS_DIR, file), path.join(stageDir, file));
  }
}

function createManifest(brand, browser) {
  const manifest = JSON.parse(readSource('manifest.json'));
  if (brand.name) {
    manifest.name = brand.name;
    manifest.description = brand.description;
    manifest.action.default_title = brand.name;
  }
  if (browser === 'firefox') {
    manifest.browser_specific_settings = {
      gecko: { id: brand.geckoId, strict_min_version: FIREFOX_MIN_VERSION },
    };
  }
  return manifest;
}

/** Writes the unpacked extension for one brand and browser into `stageDir`. */
export function stageExtension(brand, browser, stageDir) {
  fs.rmSync(stageDir, { recursive: true, force: true });
  fs.mkdirSync(stageDir, { recursive: true });
  for (const entry of ['icons', 'lib', 'popup.js']) {
    fs.cpSync(path.join(ROOT_DIR, entry), path.join(stageDir, entry), { recursive: true });
  }

  const write = (file, content) => fs.writeFileSync(path.join(stageDir, file), content);
  write('popup.css', brandCss(readSource('popup.css'), brand));
  write('popup.html', brandHtml(readSource('popup.html'), brand));
  write('lib/brand.js', `export const BRAND = ${JSON.stringify(brand.config, null, 2)};\n`);
  write('manifest.json', `${JSON.stringify(createManifest(brand, browser), null, 2)}\n`);
  if (brand.isPrivate) addCommandDeck(stageDir);
}

function buildPackage(brand, browser) {
  const outDir = path.join(ROOT_DIR, brand.isPrivate ? 'dist-command' : 'dist');
  const stageDir = path.join(outDir, '.staging');
  const zipPath = path.join(outDir, `${brand.slug}-hangar-sync-${browser}.zip`);
  stageExtension(brand, browser, stageDir);
  fs.rmSync(zipPath, { force: true });
  execFileSync('zip', ['-r', '-q', '-X', zipPath, '.'], { cwd: stageDir });
  fs.rmSync(stageDir, { recursive: true, force: true });
  return zipPath;
}

function main(args) {
  const commandOnly = args.includes('--command-only');
  const includeCommand = commandOnly || args.includes('--command');
  const brands = BRANDS.filter((brand) => (brand.isPrivate ? includeCommand : !commandOnly));
  for (const brand of brands) {
    for (const browser of BROWSERS) {
      console.log(`Built: ${path.relative(ROOT_DIR, buildPackage(brand, browser))}`);
    }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
