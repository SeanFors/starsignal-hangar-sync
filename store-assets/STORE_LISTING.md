# CertiFleet · Hangar Sync — Store Submission Kit (Chrome Web Store & Firefox AMO)

Ready-to-paste metadata, permission justifications, and assets for publishing **CertiFleet · Hangar Sync** to the **Chrome Web Store** (covers Chrome, Brave, Edge, Opera) and **Firefox Add-ons (AMO)**.

---

## 1. Upload Packages (Built via `node scripts/build-packages.mjs`)
- **Chrome / Brave / Edge:** `dist/certifleet-hangar-sync-chrome-brave.zip`
- **Firefox (AMO):** `dist/certifleet-hangar-sync-firefox.zip`

## 2. Promotional Graphics (Included in `store-assets/`)
- **Small Promo Tile (440×280):** `store-assets/promo-small-440x280.png`
- **Marquee Promo Banner (1400×560):** `store-assets/promo-marquee-1400x560.png`
- **Store Screenshot (1280×800):** `store-assets/screenshot-1280x800.png`
- **Store Icon (128×128):** `icons/icon-128.png`

---

## 3. Listing Copy

### Name
`CertiFleet · Hangar Sync`

### Short Description (<= 132 chars)
`Privately sync your Star Citizen RSI Hangar to certifleet.org and CertiFleet Glass, or export CSV/JSON. 100% local, zero passwords.`

### Detailed Description
```text
CertiFleet · Hangar Sync is a free, open-source, privacy-first browser extension for Star Citizen pilots.

WHAT IT DOES
• Reads your currently open RSI "My Hangar" page locally in your browser (ships, custom ship names, and insurance tiers).
• Syncs your fleet in one click to certifleet.org (and automatically to your local CertiFleet Glass cockpit app if running).
• Exports clean CSV or JSON backups directly to your computer.
• Supports custom white-label organization fleet URLs via the optional drawer.

PRIVACY & SECURITY FIRST
• Zero passwords or RSI login tokens requested or stored.
• Zero remote tracking servers or analytics — everything stays in your browser or on your own PC.
• Only runs when you click the extension icon on your RSI Hangar page.
```

### Category
- Chrome Web Store: **Productivity** (or **Tools / Gaming**)
- Firefox AMO: **Games & Entertainment**

### Support / Homepage / Privacy URLs
- **Homepage:** `https://www.certifleet.org`
- **Support / Source:** `https://github.com/SeanFors/starsignal-hangar-sync`
- **Privacy Policy:** `https://github.com/SeanFors/starsignal-hangar-sync/blob/main/PRIVACY.md`

---

## 4. Permission Justifications (For Store Reviewers)

- **`activeTab`:** Only accesses the currently active browser tab when the user clicks the extension popup button, to verify whether the user is on their RSI My Hangar page.
- **`scripting`:** Injects a read-only DOM parser function on demand (only when the user clicks "Sync" or "Export") to read ship titles, custom names, and insurance labels from the user's open RSI My Hangar page.
- **`host_permissions` (`https://robertsspaceindustries.com/account/pledges*`):** Allows reading paginated RSI My Hangar pages using the user's existing browser session without ever requesting credentials.
- **`host_permissions` (`http://127.0.0.1:47110/*`, `http://localhost:47110/*`):** Allows optional local loopback sync to the user's own locally running CertiFleet Glass desktop/tablet companion app.

## 5. Privacy Practices Declaration
- **Single Purpose:** Privately import a user's Star Citizen RSI Hangar ship list into CertiFleet (or export CSV/JSON).
- **Data Collection:** None. Does not collect, transmit, sell, or log any personally identifiable information, browsing history, or authentication credentials.
- **Remote Code:** None. All code is bundled inside the extension package.
