import { BRAND as CERTIFLEET } from '../lib/brand.js';
import { ORG_PROFILES } from './org-profiles.js';

const EXO = ORG_PROFILES.exoastra;

/** The org profile covers the main colors; these are the status colors that go with them. */
const EXO_THEME = {
  ...EXO.vars,
  '--ok': '#34d399',
  '--ok-bg': 'rgba(52, 211, 153, 0.12)',
  '--ok-border': 'rgba(52, 211, 153, 0.42)',
  '--ok-ink': '#a7f3d0',
  '--warn': '#e9c46a',
  '--warn-bg': '#242119',
  '--warn-hover-bg': '#302b1e',
  '--warn-border': 'rgba(233, 196, 106, 0.52)',
  '--warn-ink': '#f5df9c',
  '--error': '#f87171',
  '--error-bg': '#281b26',
  '--error-border': 'rgba(248, 113, 113, 0.52)',
  '--error-ink': '#fca5a5',
};

const EXO_LOOK = { theme: EXO_THEME, crestSvg: EXO.crestSvg, heading: 'EXO <span>ASTRA</span>' };

/**
 * Every brand the extension ships as. `config` becomes lib/brand.js in the package, and a brand with
 * no `look` keeps the CertiFleet one that is checked in.
 */
export const BRANDS = [
  {
    slug: 'certifleet',
    geckoId: 'hangar-sync@certifleet.org',
    config: CERTIFLEET,
  },
  {
    slug: 'exoastra',
    geckoId: 'hangar-sync@exoastra.org',
    name: 'Exo Astra · Hangar Sync',
    description:
      'Privately sync your Star Citizen RSI Hangar to starsignal.exoastra.org and Exo Astra Glass, or export CSV/JSON.',
    look: EXO_LOOK,
    config: {
      orgId: 'exoastra',
      glassLabel: 'Exo Astra Glass',
      exportSourceId: 'exoastra-hangar-sync',
      fleetUrl: EXO.fleetUrl,
      filePrefix: 'exoastra-fleet',
    },
  },
  {
    slug: 'command',
    isPrivate: true,
    geckoId: 'command-hangar-sync@exoastra.org',
    name: 'Command Deck · Hangar Sync',
    description:
      'Private multi-org RSI Hangar Sync & portal launcher (Exo Astra, Containment Loss & CertiFleet) with separate per-org fleets.',
    look: EXO_LOOK,
    config: {
      orgId: 'exoastra',
      glassLabel: 'Command Glass',
      exportSourceId: 'command-hangar-sync',
      fleetUrl: EXO.fleetUrl,
      filePrefix: 'exoastra-fleet',
    },
  },
];
