# Star Signal · RSI Hangar Sync (Chrome Extension)

A lightweight, 100% client-side Manifest V3 browser extension for Chrome, Edge, and Brave that privately syncs your Star Citizen RSI **My Hangar** pledges to **Star Signal**:

- **Exo Astra:** `https://starsignal.exoastra.org/fleet`
- **Containment Loss:** `https://starsignal.containmentloss.com/fleet`

Completely standalone — no desktop app, no backend server, and no RSI credentials ever leave your browser.

## Features (v1.2.0)
- **Rich Pledge & Pack Extraction:** Scans every page of `robertsspaceindustries.com/account/pledges` (including multi-ship packs) to extract `{ name, customName?, insurance? }` while filtering out non-ship hangar noise (Paints/Liveries, Posters, Flair, Soundtracks, SC/SQ42 Digital Downloads, Hangar passes, Name Reservations, and unapplied CCUs).
- **Custom Ship Names & Insurance Badges:** Preserves christened vessel names and normalizes pledge insurance (`Lifetime Insurance` -> `LTI`, `120 Month Insurance` -> `120M`, `10 Year Insurance` -> `10Y`, `24 Month Insurance` -> `24M`, `6 Month Insurance` -> `6M`, etc.), deduplicating hulls while keeping custom names and highest insurance (`LTI` preferred).
- **Hangar Delta Summary:** Tracks your previous scan locally (`starsignal:hangar-sync:last-scan`) and renders a compact telemetry summary card (e.g. `34 hulls · +2 new · 18 LTI · 3 named`).
- **Dual-Org Switcher & 1-Click Sync Both:** Toggle between **Exo Astra** and **Containment Loss** themes, or check **"Sync both org sites (Exo Astra + Containment Loss)"** to push your fleet to both Star Signal org portals in one click.
- **Direct `#import=` Hand-Off & Rich Exports:** Passes your fleet via client-side `#import=` URL hash fragment (never sent to any server) or exports clean CSV (`ship,custom_name,insurance`) and JSON snapshots.

## Install (Developer Mode / Unpacked)
1. Download the latest `starsignal-hangar-sync-v1.2.0.zip` from [Releases](https://github.com/SeanFors/starsignal-hangar-sync/releases) and unzip it.
2. Open `chrome://extensions` (or `edge://extensions` / `brave://extensions`).
3. Toggle **Developer mode** ON (top right).
4. Click **Load unpacked** and select the unzipped folder.
5. Visit `https://robertsspaceindustries.com/account/pledges`, click the **Star Signal · Hangar Sync** icon, choose your org (or enable **Sync both org sites**), and click **Sync**.

## Privacy
See [PRIVACY.md](./PRIVACY.md). This extension stores zero credentials, collects zero analytics, and makes zero network requests outside `robertsspaceindustries.com/account/pledges`.
