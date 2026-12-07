# Privacy Policy — Star Signal · RSI Hangar Sync

**Star Signal · RSI Hangar Sync** runs 100% locally inside your browser.

- **No credentials collected:** The extension never asks for, reads, or stores your RSI username, password, or authentication cookies. It only reads the pledge titles rendered on `https://robertsspaceindustries.com/account/pledges` when you explicitly click Sync or Export.
- **No external servers or analytics:** No data is transmitted to any third-party server, telemetry service, or database.
- **URL fragment hand-off:** When you click Sync, your pledge titles are encoded into the `#import=` URL hash fragment and opened locally on `starsignal.exoastra.org/fleet` or `starsignal.containmentloss.com/fleet`. Hash fragments are never transmitted in HTTP requests to the web host and are stored solely in your browser's `localStorage`.
- **Minimal permissions:** The extension requests only `activeTab`, `scripting`, and host access to `https://robertsspaceindustries.com/account/pledges*`.
