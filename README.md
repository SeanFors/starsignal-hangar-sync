# CertiFleet · Hangar Sync (Chrome, Brave, Edge & Firefox Extension)

A lightweight, 100% local Manifest V3 browser extension for **Chrome, Edge, Brave, and Firefox** that privately syncs your Star Citizen RSI **My Hangar** pledges to **certifleet.org** (and optionally the local **CertiFleet Glass** desktop companion), or exports clean CSV/JSON snapshots.

- **Default Destination:** `https://www.certifleet.org/fleet`
- **Custom / White-Label Support:** Point Hangar Sync at any custom org fleet URL (such as **Exo Astra** at `https://starsignal.exoastra.org/fleet`) directly from the popup, or build white-label packages with `node scripts/build-packages.mjs`.

Completely private — zero passwords, zero backend servers, and no RSI credentials ever leave your browser.

## Features
- **Multi-Hull Instance Tracking:** Preserves every individual hull instance — including multiple copies of the same ship across standalone pledges and multi-ship packs — via unique `instanceId` and `pledgeId` metadata.
- **Accurate Multiset Hangar Deltas:** Tracks your previous scan locally (`certifleet:hangar-sync:last-scan`) using a multiset frequency map so acquiring a duplicate hull accurately reports `+1 new` and melting one reports `-1 removed` next to your hull, LTI, named, and duplicate counts.
- **All-or-Nothing Scans:** Retries a page that fails for a moment. If RSI stops responding or signs you out partway through, nothing is synced, so a partial scan never replaces your full fleet.
- **Rich Pledge, Custom Name & Insurance Extraction:** Scans all pages of `robertsspaceindustries.com/account/pledges` (skipping redundant page-1 requests, detecting RSI sign-in pages vs. empty hangars, and warning if the 50-page cap is reached) while filtering out non-ship noise (Paints/Liveries, Posters, Flair, Soundtracks, SC/SQ42 Digital Downloads, Hangar passes, Name Reservations, and unapplied CCUs). Preserves christened ship names, warbond flags, and normalized insurance tiers (`LTI`, `10Y`, `120M`, `24M`, `6M`, `STD`).
- **Optional CertiFleet Glass Local Sync:** Automatically detects a locally running **CertiFleet Glass** companion on `http://127.0.0.1:47110` and pushes your fleet over loopback alongside web sync — with an amber warning and one-click **Retry Glass Sync** button if Glass goes offline mid-sync.
- **Direct `#import=` Hand-Off & Rich Exports:** Passes your fleet via client-side `#import=` URL hash fragment (never sent in HTTP requests) or exports clean CSV (`ship,custom_name,insurance,instance_id,warbond`) and JSON snapshots (automatically disabled with helper guidance when off the RSI Hangar page).
- **Accessible Keyboard & Gamepad Navigation:** WCAG AA contrast, visible `:focus-visible` rings, ARIA live status updates, and lightweight Web Gamepad API navigation (D-pad / Left Stick to move focus, A to activate, B to close).

## Install

### Chrome, Brave, or Edge (Developer Mode / Unpacked)
1. Download the latest `certifleet-hangar-sync-chrome-brave.zip` (or `exoastra-hangar-sync-chrome-brave.zip`) and unzip it.
2. Open `chrome://extensions` (or `brave://extensions` / `edge://extensions`).
3. Toggle **Developer mode** ON (top right).
4. Click **Load unpacked** and select the unzipped folder.
5. Visit `https://robertsspaceindustries.com/account/pledges`, click the **CertiFleet · Hangar Sync** icon, and click **Sync**.

### Firefox
1. Download the latest `certifleet-hangar-sync-firefox.zip` (or `exoastra-hangar-sync-firefox.zip`).
2. For temporary local testing, open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on…**, and select the unzipped `manifest.json` (or install a signed `.xpi` from releases / AMO).
3. Visit `https://robertsspaceindustries.com/account/pledges`, open the popup, and click **Sync**.

## Build Release Packages
Generate all four browser & brand ZIP archives (`certifleet` and `exoastra`, Chrome/Brave and Firefox) in `dist/`:

```bash
node scripts/build-packages.mjs
```

## Development
Load the repository folder itself as an unpacked extension; there is no compile step.

```bash
npm ci
npm run check   # formatting, lint and tests
```

- `popup.js` holds the popup's state and responds to clicks.
- `lib/view.js` draws the popup. `lib/fleet.js`, `lib/destination.js`, `lib/export.js`, and `lib/wording.js` are plain rules with no browser access.
- `lib/scanner.js` runs inside the RSI tab. The browser sends it there as text, so it can't import anything.
- `scripts/brands.mjs` lists the brands. To add one, add an entry there.
- To release, set `version` in `manifest.json` and push the matching tag (such as `v2.2.0`).

## Privacy
See [PRIVACY.md](./PRIVACY.md). This extension stores zero credentials, collects zero analytics, and makes zero remote network requests outside `robertsspaceindustries.com/account/pledges` (plus optional loopback sync to `127.0.0.1:47110` when CertiFleet Glass is running locally).
