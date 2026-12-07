# Star Signal · RSI Hangar Sync (Chrome Extension)

A lightweight, 100% client-side Manifest V3 browser extension for Chrome, Edge, and Brave that privately syncs your Star Citizen RSI **My Hangar** pledges to **Star Signal**:

- **Exo Astra:** `https://starsignal.exoastra.org/fleet`
- **Containment Loss:** `https://starsignal.containmentloss.com/fleet`

Completely standalone — no desktop app, no backend server, and no RSI credentials ever leave your browser.

## Features
- **Dual-Org Switcher:** Toggle between **Exo Astra** and **Containment Loss** in 1 click (popup adapts to the selected org's colors).
- **Paginated Hangar Scan:** Walks every page of `robertsspaceindustries.com/account/pledges` using your active browser session.
- **Direct `#import=` Hand-Off:** Opens your chosen Star Signal `/fleet` page with your detected ship list encoded in the URL fragment (never sent to any server).
- **Portable Exports:** Download a clean CSV or JSON snapshot of your hangar anytime.

## Install (Developer Mode / Unpacked)
1. Download the latest `starsignal-hangar-sync-v*.zip` from [Releases](https://github.com/SeanFors/starsignal-hangar-sync/releases) and unzip it.
2. Open `chrome://extensions` (or `edge://extensions` / `brave://extensions`).
3. Toggle **Developer mode** ON (top right).
4. Click **Load unpacked** and select the unzipped folder.
5. Visit `https://robertsspaceindustries.com/account/pledges`, click the **Star Signal · Hangar Sync** icon, choose your org, and click **Sync**.

## Privacy
See [PRIVACY.md](./PRIVACY.md). This extension stores zero credentials, collects zero analytics, and makes zero network requests outside `robertsspaceindustries.com/account/pledges`.
