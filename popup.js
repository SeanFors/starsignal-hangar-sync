const DEFAULT_SITE_URL = 'https://www.certifleet.org/fleet';
const GLASS_LABEL = 'CertiFleet Glass';
const GLASS_LOCAL_BASE = 'http://127.0.0.1:47110';
const RSI_HANGAR_URL = 'https://robertsspaceindustries.com/account/pledges';
const CUSTOM_URL_KEY = 'certifleet:hangar-sync:custom-url';
const LAST_SCAN_KEY = 'certifleet:hangar-sync:last-scan';
const LAST_SUMMARY_KEY = 'certifleet:hangar-sync:last-summary';
const SHIPS_ONLY_KEY = 'certifleet:hangar-sync:ships-only';
const EXPORT_SOURCE_ID = 'certifleet-hangar-sync';
const TARGET_ORG_ID = 'certifleet';

function resolveOrgIdForTarget(site) {
  const host = String(site?.host || '').toLowerCase();
  if (host.includes('exoastra')) return 'exoastra';
  if (host.includes('containmentloss')) return 'containmentloss';
  if (host.includes('certifleet')) return 'certifleet';
  return TARGET_ORG_ID;
}

function validateCustomUrl(rawUrl) {
  const cleaned = String(rawUrl || '').trim();
  if (!cleaned) {
    return { valid: true, url: '' };
  }
  let parsed;
  try {
    parsed = new URL(cleaned);
  } catch {
    return { valid: false, error: 'Invalid URL — enter a full address starting with https:// or http://' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { valid: false, error: 'Invalid URL — protocol must be https:// or http://' };
  }
  const host = String(parsed.hostname || '');
  const validHost =
    host === 'localhost' ||
    /^\[[0-9a-f:]+\]$/i.test(host) ||
    /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i.test(host);
  if (!validHost) {
    return {
      valid: false,
      error: 'Invalid hostname — enter a valid domain (e.g. https://www.certifleet.org/fleet).',
    };
  }
  return {
    valid: true,
    url: parsed.toString().replace(/#.*$/, ''),
    parsed,
  };
}

function getExtensionVersion() {
  try {
    const version = typeof chrome !== 'undefined' && chrome.runtime?.getManifest?.()?.version;
    if (version) return String(version);
  } catch {}
  return '2.1.0';
}

function resolveTargetSite(rawCustomUrl) {
  const checked = validateCustomUrl(rawCustomUrl);
  if (checked.valid && checked.url && checked.parsed) {
    const host = checked.parsed.hostname.replace(/^www\./, '');
    return {
      url: checked.url,
      origin: checked.parsed.origin,
      host,
      filePrefix: host.replace(/[^a-z0-9]+/gi, '-') + '-fleet',
      isCustom: true,
    };
  }
  const defaultParsed = new URL(DEFAULT_SITE_URL);
  const defaultHost = defaultParsed.hostname.replace(/^www\./, '');
  return {
    url: DEFAULT_SITE_URL,
    origin: defaultParsed.origin,
    host: defaultHost,
    filePrefix:
      defaultHost === 'certifleet.org'
        ? 'certifleet-fleet'
        : `${defaultHost.replace(/[^a-z0-9]+/gi, '-')}-fleet`,
    isCustom: false,
  };
}

function normalizeShipKey(str) {
  const base = String(str || '')
    .toLowerCase()
    .replace(/^(?:standalone\s+ships?|game\s+packages?|packages?|starter\s+packs?|combo)\s*[-–:]\s*/i, '')
    .replace(/\b(?:warbond|lti|lifetime\s+insurance)\b/gi, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  const strippedMfg = base
    .replace(
      /^(?:aegis|anvil|aopoa|argo|banu|consolidated\s+outland|crusader|drake|esperia|gatac|greycat|kruger|mirai|misc|musashi|origin|roberts\s+space\s+industries|rsi|tumbril|vanduul|xian)\s+/i,
      ''
    )
    .trim();
  return strippedMfg.length >= 2 ? strippedMfg : base;
}

function computeHangarDelta(ships, previousNames) {
  const total = ships.length;
  const ltiCount = ships.filter((s) => String(s.insurance || '').toUpperCase() === 'LTI').length;
  const namedCount = ships.filter((s) => Boolean(s.customName && String(s.customName).trim())).length;

  const hullCounts = new Map();
  for (const ship of ships) {
    const k = normalizeShipKey(ship.name);
    if (!k) continue;
    hullCounts.set(k, (hullCounts.get(k) || 0) + 1);
  }
  let multiCount = 0;
  for (const count of hullCounts.values()) {
    if (count > 1) multiCount += count - 1;
  }

  let deltaSegment = '';
  let deltaBadge = 'Initial sync';
  let deltaTone = 'ok';
  const addedNames = [];
  let removedCount = 0;

  if (Array.isArray(previousNames)) {
    const prevCounts = new Map();
    for (const entry of previousNames) {
      const k = normalizeShipKey(typeof entry === 'string' ? entry : entry?.name || '');
      if (!k) continue;
      prevCounts.set(k, (prevCounts.get(k) || 0) + 1);
    }

    for (const ship of ships) {
      const k = normalizeShipKey(ship.name);
      if (!k) continue;
      const remaining = prevCounts.get(k) || 0;
      if (remaining > 0) {
        prevCounts.set(k, remaining - 1);
      } else {
        addedNames.push(ship.name);
      }
    }

    for (const remaining of prevCounts.values()) {
      if (remaining > 0) removedCount += remaining;
    }

    if (addedNames.length > 0 && removedCount > 0) {
      deltaSegment = `+${addedNames.length} new / -${removedCount}`;
      deltaBadge = deltaSegment;
      deltaTone = 'ok';
    } else if (addedNames.length > 0) {
      deltaSegment = `+${addedNames.length} new`;
      deltaBadge = deltaSegment;
      deltaTone = 'ok';
    } else if (removedCount > 0) {
      deltaSegment = `-${removedCount} removed`;
      deltaBadge = deltaSegment;
      deltaTone = 'warn';
    } else {
      deltaSegment = '+0 new';
      deltaBadge = 'Up to date';
      deltaTone = 'neutral';
    }
  }

  const parts = [`${total} ${total === 1 ? 'hull' : 'hulls'}`];
  if (deltaSegment) parts.push(deltaSegment);
  parts.push(`${ltiCount} LTI`);
  parts.push(`${namedCount} named`);

  let detailText = '';
  if (addedNames.length > 0) {
    const preview = addedNames.slice(0, 3).join(', ');
    const extra = addedNames.length > 3 ? ` +${addedNames.length - 3} more` : '';
    detailText = `New: ${preview}${extra}`;
  }

  return {
    total,
    ltiCount,
    namedCount,
    multiCount,
    addedCount: addedNames.length,
    removedCount,
    addedNames,
    deltaBadge,
    deltaTone,
    metricsText: parts.join(' · '),
    detailText,
  };
}

function encodeImportPayload(ships) {
  const payload = { v: 2, replaceRsi: true, ships };
  const json = JSON.stringify(payload);
  const b64 =
    typeof btoa === 'function'
      ? btoa(unescape(encodeURIComponent(json)))
      : Buffer.from(json, 'utf8').toString('base64');
  return `#import=${encodeURIComponent(b64)}`;
}

function csvEscape(val) {
  return `"${String(val ?? '').replace(/"/g, '""')}"`;
}

function buildCsvContent(ships) {
  return [
    'ship,custom_name,insurance,instance_id,warbond',
    ...ships.map((s) =>
      [
        csvEscape(s.name),
        csvEscape(s.customName || ''),
        csvEscape(s.insurance || ''),
        csvEscape(s.instanceId || ''),
        csvEscape(s.warbond ? 'true' : 'false'),
      ].join(',')
    ),
  ].join('\n');
}

function groupShipsForPreview(ships) {
  if (!Array.isArray(ships) || ships.length === 0) return [];
  const rows = [];
  const unnamedGroups = new Map();

  for (const ship of ships) {
    if (!ship || !ship.name) continue;
    const customName = ship.customName ? String(ship.customName).trim() : '';
    const insurance = ship.insurance ? String(ship.insurance).toUpperCase() : '';
    const warbond = Boolean(ship.warbond);

    if (customName) {
      rows.push({
        name: ship.name,
        customName,
        insurance,
        warbond,
        count: 1,
      });
    } else {
      const groupKey = `${normalizeShipKey(ship.name)}|${insurance}|${warbond ? '1' : '0'}`;
      const existing = unnamedGroups.get(groupKey);
      if (existing) {
        existing.count += 1;
      } else {
        const entry = {
          name: ship.name,
          customName: '',
          insurance,
          warbond,
          count: 1,
        };
        unnamedGroups.set(groupKey, entry);
        rows.push(entry);
      }
    }
  }

  rows.sort((a, b) => {
    const byName = a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    if (byName !== 0) return byName;
    if (a.customName && !b.customName) return -1;
    if (!a.customName && b.customName) return 1;
    return a.customName.localeCompare(b.customName, undefined, { sensitivity: 'base' });
  });

  return rows;
}

function formatRelativeTime(isoString, nowMs = Date.now()) {
  if (!isoString) return '';
  const ts = Date.parse(isoString);
  if (!Number.isFinite(ts)) return '';
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 45) return 'Just now';
  if (diffSec < 3600) return `${Math.max(1, Math.round(diffSec / 60))}m ago`;
  if (diffSec < 86400) return `${Math.round(diffSec / 3600)}h ago`;
  if (diffSec < 86400 * 30) return `${Math.round(diffSec / 86400)}d ago`;
  return new Date(ts).toLocaleDateString();
}

/**
 * Self-contained function serialized into the RSI My Hangar tab via chrome.scripting.executeScript.
 * Optional `overrideDocs` parameter allows direct unit testing in Node without a browser tab.
 */
async function injectedHangarScanner(overrideDocs, options) {
  const shipsOnly = options?.shipsOnly !== false;
  const INSURANCE_RANK = (code) => {
    if (!code) return 0;
    const upper = String(code).toUpperCase();
    if (upper === 'LTI') return 1000000;
    const y = upper.match(/^(\d+)Y$/);
    if (y) return parseInt(y[1], 10) * 12 + 0.5;
    const m = upper.match(/^(\d+)M$/);
    if (m) return parseInt(m[1], 10);
    if (upper === 'STD') return 1;
    return 0;
  };

  const parseInsurance = (raw) => {
    const text = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!text) return null;
    let best = null;
    const consider = (badge) => {
      if (badge && INSURANCE_RANK(badge) > INSURANCE_RANK(best)) {
        best = badge;
      }
    };
    if (/\blifetime\s+insurance\b/i.test(text) || /(?:^|[\s\-–(])lti(?:$|[\s\-–)])/i.test(text)) {
      consider('LTI');
    }
    for (const m of text.matchAll(/\b(\d+)\s*[-\s]?\s*years?\s+(?:(?:\w+)\s+)?insurance\b/gi)) {
      consider(`${parseInt(m[1], 10)}Y`);
    }
    for (const m of text.matchAll(/\b(\d+)\s*[-\s]?\s*months?\s+(?:(?:\w+)\s+)?insurance\b/gi)) {
      consider(`${parseInt(m[1], 10)}M`);
    }
    if (/\biae\s+insurance\b/i.test(text)) {
      consider('10Y');
    }
    if (/\bstandard\s+hangar\s+insurance\b/i.test(text)) {
      consider('STD');
    }
    return best;
  };

  const PACK_BONUS_PATTERNS = [
    /\b(?:lifetime|\d+\s*[-\s]?\s*(?:month|year)s?|standard(?:\s+hangar)?|iae)\s+insurance\b/i,
    /^insurance$/i,
    /^lti$/i,
    /\bdigital\s+download\b/i,
    /^star\s+citizen\s+digital\b/i,
    /^squadron\s*42\b/i,
    /\bsoundtrack\b/i,
    /\bdigital\s+(?:star\s+map|art\s*book|manual|comic|novella|making\s+of)\b/i,
    /\b(?:engineering|squadron\s*42|star\s+citizen)\s+manual\b/i,
    /\blegacy\s+alpha\b/i,
    /\b(?:arena\s+commander|star\s+marine|alpha|beta)\s+(?:pass|access)\b/i,
    /\bstarting\s+money\b/i,
    /^(?:starting\s+money\s*:?\s*)?\d[\d,.]*\s*(?:uec|rec)\b/i,
    /\buec\s+(?:chit|credits?)\b/i,
    /\b(?:self[-\s]?land|aeroview|vfg\s+industrial|revel\s*(?:&|and)\s*york|asteroid|discount|business|deluxe)\s+hangar\b/i,
    /^starting\s+hangar\b/i,
    /\bhangar(?:\s+pass|\s+level|\s+upgrade)?$/i,
    /\bname\s+reservation\b/i,
    /\bserial\s+number\b/i,
  ];

  const EXPLICIT_NON_SHIP_PATTERNS = [
    // Paints, liveries, skins, decals, patches
    /\b(?:paints?|liver(?:y|ies)|skins?|decals?|patch(?:es)?)\b/i,
    // Statues, models, schematics, hangar boxes, trophies, collectibles & flair
    /\b(?:posters?|flair|troph(?:y|ies)|plush(?:ie|y)?|statues?|statuettes?|dioramas?|snowglobes?|pennants?|banners?|badges?|medals?|coins?|pins?|flags?|bobbleheads?|figurines?)\b/i,
    /\b(?:schematics?|blueprints?|holographic|holo(?:gram)?s?|models?|boxes?|box)\b/i,
    /\btakuetsu\b/i,
    /\bpuglisi\s+collection\b/i,
    /\blocker\s+from\s+another\s+universe\b/i,
    /\bspace\s+globe\b/i,
    /\b(?:holotable|jukebox|fishtank|fish\s+tank|workbench|patron\s+of\s+the\s+arts|vending\s+machine|fabricator)\b/i,
    /\b(?:paintings?|decorations?|furniture|lamps?|cots?|beds?|chairs?|tables?|desks?|cabinets?|shelves?|rugs?|carpets?|magazines?|books?|calendars?|mugs?|cups?|glasses|bottles?|barware|liquor)\b/i,
    /\b(?:space\s+)?(?:plants?|cactus|cacti|flowers?|blossoms?|mushrooms?|moss|trees?|vines?|bonsai|terrariums?)\b/i,
    // Rewards, event souvenirs, goodies packs (never match bare "citizencon" so Mustang CitizenCon 2948 Edition stays valid)
    /\b(?:digital\s+goodies|goodies\s+pack|war\s+bond|gamescom|christmas\s+reward|luminalia|vip\s+ticket|access\s+pass|citizencon\s+\d*\s*(?:ticket|goodies|pack|digital|trophy|flair))\b/i,
    /\bcommemorative\s+(?:coin|medal|badge|pin|trophy|poster|plaque)\b/i,
    /\b\d+[mk]?\s+reward\b/i,
    /\breward\s+\d{4}\b/i,
    // Ship upgrades / CCUs
    /^ship\s+upgrades?\s*[-–:]/i,
    /^upgrades?\s*[-–:]/i,
    /\bto\s+.+\s+upgrade(?:\s+edition|\s+warbond|\s+standard)?$/i,
    /\bccu\b/i,
    // Gear, apparel, armor & body slots
    /^(?:subscribers?\s+exclusive|gear|merchandise|apparel|clothing|armor|armour|weapons?|fps\s+weapons?|components?|add-ons)\s*[-–:]/i,
    /\b(?:armor|armour|arms|legs|torso|core|undersuits?|helmets?|backpacks?|flight\s+suits?|envirosuits?|spacesuits?|exosuits?)\b/i,
    /\b(?:t-shirts?|shirts?|hoodies?|jackets?|coats?|vests?|beanies?|hats?|caps?|goggles|monocle|eyepatch|bandana|scarf|pants|trousers|shorts|gloves|boots|shoes|duster|poncho|overcoat)\b/i,
    /\b(?:pembroke|novikov|morozov|artimex|arden-sl|chiron|gcd-army|inquisitor|orc-mk|adp-mk|calico|macflex|true\s*def|defiance|dustup|clash|microid|stitcher|citadel)\b/i,
    // FPS weapons, attachments & tools
    /\b(?:sniper\s+rifle|assault\s+rifle|battle\s+rifle|railgun|missile\s+launcher|rocket\s+launcher|smg|shotgun|pistol|revolver|lmg|grenade\s+launcher|medgun|paramed|multitool|multi-tool|tractor\s+beam\s+attachment|combat\s+knife|knife|dagger|sword|grenade|medpen|hemozal|optics?|scopes?|suppressors?|silencers?|muzzle|compensator|flash\s+hider|laser\s+pointer|flashlight)\b/i,
  ];

  const isPackBonusTitle = (t) => PACK_BONUS_PATTERNS.some((re) => re.test(t));
  const isExplicitNonShipTitle = (t) => EXPLICIT_NON_SHIP_PATTERNS.some((re) => re.test(t));
  const isNonShipTitle = (t) => isPackBonusTitle(t) || (shipsOnly && isExplicitNonShipTitle(t));

  const cleanCustomName = (raw) => {
    if (!raw) return '';
    const cleaned = String(raw)
      .replace(/\s+/g, ' ')
      .trim()
      .replace(
        /^(?:custom\s+(?:ship|vessel)\s+name|ship\s+name|vessel\s+name|christened(?:\s+name)?|name)\s*[:\-–]\s*/i,
        ''
      )
      .trim()
      .replace(/^["'“”‘’]+|["'“”‘’]+$/g, '')
      .trim();
    if (cleaned.length < 2 || cleaned.length > 64) return '';
    if (
      /^(?:none|n\/a|null|undefined|rename|edit|change\s+name|name\s+your\s+ship|name\s+reservation|-)$/i.test(
        cleaned
      ) ||
      /\bname\s+reservation\b/i.test(cleaned)
    ) {
      return '';
    }
    return cleaned;
  };

  const readCustomName = (root, excludeItems = false) => {
    if (!root) return '';
    const isInsideExcluded = (el) => excludeItems && Boolean(el.closest && el.closest('.item'));

    for (const el of root.querySelectorAll('.custom-name-text, .js-custom-name, [data-custom-name]')) {
      if (isInsideExcluded(el)) continue;
      const val = cleanCustomName(el.getAttribute('data-custom-name') || el.textContent);
      if (val) return val;
    }

    for (const el of root.querySelectorAll('.custom-name, .ship-custom-name, .vessel-name')) {
      if (isInsideExcluded(el)) continue;
      const clone = el.cloneNode(true);
      clone.querySelectorAll('a, button, .rename, .edit').forEach((n) => n.remove());
      const val = cleanCustomName(clone.textContent);
      if (val) return val;
    }

    const textTargets = excludeItems
      ? Array.from(root.querySelectorAll('.title-col, .wrapper-col, .also-contains, .alsocontains'))
      : [root];
    for (const target of textTargets) {
      const lines = String(target.textContent || '').split(/[\r\n]+/);
      for (const line of lines) {
        const trimmed = line.trim();
        const m = trimmed.match(
          /^(?:custom\s+(?:ship|vessel)\s+name|vessel\s+name|christened\s+name|name)\s*:\s*(.+)$/i
        );
        if (m) {
          const val = cleanCustomName(m[1]);
          if (val) return val;
        }
      }
    }
    return '';
  };

  const cleanPledgeShipName = (raw, isFallbackHeader = false) => {
    let s = String(raw || '').replace(/\s+/g, ' ').trim();
    if (!s) return '';
    if (isFallbackHeader) {
      s = s
        .replace(/^(?:standalone\s+ships?|game\s+packages?|packages?|starter\s+packs?|combo)\s*[-–:]\s*/i, '')
        .replace(
          /\s*[-–]\s*(?:warbond|lti|lifetime\s+insurance|\d+\s*[-\s]?(?:month|year)s?\s+insurance|iae\s*\d*|ilw\s*\d*|invictus(?:\s+launch\s+week)?\s*\d*)+\s*$/gi,
          ''
        )
        .replace(/\s+starter\s+pack$/i, '')
        .trim();
    }
    return s;
  };

  const normalizeKey = (str) => {
    const base = String(str || '')
      .toLowerCase()
      .replace(/^(?:standalone\s+ships?|game\s+packages?|packages?|starter\s+packs?|combo)\s*[-–:]\s*/i, '')
      .replace(/\b(?:warbond|lti|lifetime\s+insurance)\b/gi, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
    const strippedMfg = base
      .replace(
        /^(?:aegis|anvil|aopoa|argo|banu|consolidated\s+outland|crusader|drake|esperia|gatac|greycat|kruger|mirai|misc|musashi|origin|roberts\s+space\s+industries|rsi|tumbril|vanduul|xian)\s+/i,
        ''
      )
      .trim();
    return strippedMfg.length >= 2 ? strippedMfg : base;
  };

  const extractFromDoc = (doc) => {
    let candidates = Array.from(doc.querySelectorAll('.list-items > li'));
    if (candidates.length === 0) {
      candidates = Array.from(
        doc.querySelectorAll('.pledge, .pledge-row, .pledge-item, [data-pledge-id]')
      );
    }
    if (candidates.length === 0) {
      candidates = Array.from(doc.querySelectorAll('.row')).filter((el) =>
        el.querySelector('.pledge-name, .js-pledge-name, h3.title, .title-col h3, .items .item')
      );
    }

    const topBlocks = candidates.filter(
      (el) => !candidates.some((other) => other !== el && other.contains(el))
    );

    const realBlocks = topBlocks.filter((el) => {
      if (el.matches && el.matches('.empty, .empy-list, .empty-list, .no-results')) return false;
      const txt = String(el.textContent || '').trim();
      if (!txt || /^(?:you have no pledges|no pledges found)/i.test(txt)) return false;
      return Boolean(
        el.querySelector(
          'h3, .pledge-name, .js-pledge-name, .title-col, .wrapper-col, .items .item, .item .title, [data-pledge-id]'
        )
      );
    });

    const extracted = [];
    const sigParts = [];

    for (const block of realBlocks) {
      const idInput = block.querySelector('input.js-pledge-id, [data-pledge-id]');
      const pledgeId =
        (idInput && (idInput.getAttribute('value') || idInput.value || idInput.getAttribute('data-pledge-id'))) || '';

      let pledgeTitle = '';
      const nameInput = block.querySelector('input.js-pledge-name');
      if (nameInput) {
        pledgeTitle = String(nameInput.getAttribute('value') || nameInput.value || '').trim();
      }
      if (!pledgeTitle) {
        const headerEl = block.querySelector('.title-col h3, h3.js-pledge-name, .pledge-name, h3.title, h3');
        if (headerEl) pledgeTitle = String(headerEl.textContent || '').replace(/\s+/g, ' ').trim();
      }

      sigParts.push(`${pledgeId}:${pledgeTitle}`);

      // 1. Collect highest insurance badge in this pledge block
      let pledgeInsurance = null;
      const considerIns = (text) => {
        const badge = parseInsurance(text);
        if (badge && INSURANCE_RANK(badge) > INSURANCE_RANK(pledgeInsurance)) {
          pledgeInsurance = badge;
        }
      };

      const rawItemEls = Array.from(
        block.querySelectorAll(
          '.items .item, .with-images .item, .without-images .item, .also-contains .item, .alsocontains .item, .pledge-items .item, .item'
        )
      );
      const itemEls = rawItemEls.filter(
        (el) => !rawItemEls.some((other) => other !== el && other.contains(el))
      );

      for (const itemEl of itemEls) {
        const tEl = itemEl.querySelector('.title');
        const kEl = itemEl.querySelector('.kind');
        const titleText = tEl ? tEl.textContent : itemEl.textContent;
        const kindText = kEl ? kEl.textContent : '';
        if (/insurance/i.test(kindText) || /insurance/i.test(titleText)) {
          considerIns(titleText);
        }
      }
      for (const extraEl of block.querySelectorAll('.also-contains, .alsocontains, .without-images, .more')) {
        considerIns(extraEl.textContent);
      }
      if (!pledgeInsurance && pledgeTitle) {
        considerIns(pledgeTitle);
      }

      // 2. Extract individual ship items inside the pledge
      const blockShips = [];
      let sawExplicitNonShipItem = false;

      for (const itemEl of itemEls) {
        const titleEl = itemEl.querySelector('.title');
        const rawTitle = String(titleEl ? titleEl.textContent : '').replace(/\s+/g, ' ').trim();
        if (!rawTitle || rawTitle.length < 2) continue;

        const kindEl = itemEl.querySelector('.kind');
        const kind = String(kindEl ? kindEl.textContent : '').replace(/\s+/g, ' ').trim();
        const isShipKind = /\b(?:ship|vehicle|spacecraft|snub|gravlev|hover)\b/i.test(kind);

        if (kind) {
          if (/insurance/i.test(kind)) continue;
          if (/\b(?:hangar|game|digital|manual|soundtrack|map|credits|uec|reservation)\b/i.test(kind)) {
            continue;
          }
          if (shipsOnly) {
            if (
              /\b(?:upgrade|weapon|component|decoration|skin|paint|livery|equipment|armor|armour|clothing|apparel|flair|poster|trophy|subscriber|merchandise|ticket)\b/i.test(
                kind
              ) ||
              !isShipKind
            ) {
              sawExplicitNonShipItem = true;
              continue;
            }
          }
        }

        if (
          shipsOnly &&
          !isShipKind &&
          itemEl.closest &&
          itemEl.closest('.without-images, .also-contains, .alsocontains')
        ) {
          sawExplicitNonShipItem = true;
          continue;
        }

        if (isPackBonusTitle(rawTitle)) continue;
        if (shipsOnly && isExplicitNonShipTitle(rawTitle)) {
          sawExplicitNonShipItem = true;
          continue;
        }

        const shipName = cleanPledgeShipName(rawTitle, false);
        if (!shipName || shipName.length < 2) continue;

        const itemCustomName = readCustomName(itemEl, false);
        blockShips.push({
          name: shipName,
          customName: itemCustomName || undefined,
        });
      }

      // 3. Fallback to pledge header title if items weren't itemized with ships
      if (blockShips.length === 0 && pledgeTitle && !sawExplicitNonShipItem && !isNonShipTitle(pledgeTitle)) {
        const isGenericMultiPack =
          itemEls.length > 0 && /\b(?:pack|bundle|collection|convoy|armada|fleet)\b/i.test(pledgeTitle) &&
          !/\bstarter\s+pack\b/i.test(pledgeTitle);
        if (!isGenericMultiPack) {
          const fallbackName = cleanPledgeShipName(pledgeTitle, true);
          if (fallbackName && fallbackName.length >= 2 && !isNonShipTitle(fallbackName)) {
            blockShips.push({ name: fallbackName });
          }
        }
      }

      // 4. Attach block-level custom name (for single-ship pledges), insurance, warbond & unique instanceId
      const blockCustomName = readCustomName(block, true);
      const isWarbond = /\bwarbond\b/i.test(pledgeTitle || '');
      for (let sIdx = 0; sIdx < blockShips.length; sIdx++) {
        const ship = blockShips[sIdx];
        if (!ship.customName && blockCustomName && blockShips.length === 1) {
          ship.customName = blockCustomName;
        }
        if (pledgeInsurance) {
          ship.insurance = pledgeInsurance;
        }
        if (isWarbond) {
          ship.warbond = true;
        }
        if (pledgeId) {
          ship.pledgeId = String(pledgeId);
          ship.instanceId = `rsi:${pledgeId}:${sIdx}`;
        } else {
          ship.instanceId = `rsi-blk:${sigParts.length}:${sIdx}:${normalizeKey(ship.name)}`;
        }
        extracted.push(ship);
      }
    }

    // Ultra-minimal fallback if RSI DOM has standalone titles without pledge block containers
    if (realBlocks.length === 0) {
      doc.querySelectorAll('.pledge-name, .js-pledge-name, h3.title').forEach((el) => {
        const raw = String(el.getAttribute?.('value') || el.value || el.textContent || '')
          .replace(/\s+/g, ' ')
          .trim();
        if (!raw || raw.length < 2 || isNonShipTitle(raw)) return;
        const ins = parseInsurance(raw);
        const cleaned = cleanPledgeShipName(raw, true);
        if (cleaned && cleaned.length >= 2 && !isNonShipTitle(cleaned)) {
          extracted.push({
            name: cleaned,
            ...(ins ? { insurance: ins } : {}),
          });
        }
      });
    }

    return {
      entries: extracted,
      rawBlockCount: realBlocks.length,
      pageSignature: sigParts.join('|'),
    };
  };

  const mergedByKey = new Map();
  const mergeEntries = (entries) => {
    for (const item of entries) {
      const hullKey = normalizeKey(item.name);
      if (!hullKey) continue;
      const key = item.instanceId || hullKey;
      const prev = mergedByKey.get(key);
      if (!prev) {
        const cleanObj = { name: item.name };
        if (item.instanceId) cleanObj.instanceId = item.instanceId;
        if (item.pledgeId) cleanObj.pledgeId = item.pledgeId;
        if (item.customName) cleanObj.customName = item.customName;
        if (item.insurance) cleanObj.insurance = item.insurance;
        if (item.warbond) cleanObj.warbond = true;
        mergedByKey.set(key, cleanObj);
      } else {
        // Prefer shorter/cleaner itemized hull title over verbose pledge title
        if (
          /^(?:standalone|package|combo)/i.test(prev.name) &&
          !/^(?:standalone|package|combo)/i.test(item.name)
        ) {
          prev.name = item.name;
        }
        if (!prev.customName && item.customName) {
          prev.customName = item.customName;
        }
        if (item.warbond) prev.warbond = true;
        if (INSURANCE_RANK(item.insurance) > INSURANCE_RANK(prev.insurance)) {
          prev.insurance = item.insurance;
        }
      }
    }
  };

  const MAX_PAGES = 50;

  const detectAuthRequired = (doc, pageUrl = '') => {
    if (/(?:\/|^)(?:signin|sign-in|login|log-in|auth|connect)(?:[/?#]|$)/i.test(String(pageUrl || ''))) {
      return true;
    }
    if (!doc) return false;
    const hasEmptyHangarNotice = Boolean(
      doc.querySelector('.list-items .empty, .empy-list, .empty-list, .no-results')
    );
    const hasSignOutLink = Boolean(
      doc.querySelector('a[href*="signout" i], a[href*="logout" i], .js-signout, .sign-out')
    );
    const bodyText = String(doc.body?.textContent || '').replace(/\s+/g, ' ').trim();
    if (hasEmptyHangarNotice || /\b(?:you have no pledges|no pledges found|your hangar is empty)\b/i.test(bodyText)) {
      return false;
    }
    const hasLoginForm = Boolean(
      doc.querySelector(
        'input[type="password"], form[action*="signin" i], form[action*="login" i], form[action*="auth" i], .js-signin-form, .signin-form, #signin-form'
      )
    );
    if (hasLoginForm && !hasSignOutLink) {
      return true;
    }
    const titleText = String(doc.title || '').trim();
    if (/\b(?:sign\s*in|log\s*in)\b/i.test(titleText) && !hasSignOutLink) {
      return true;
    }
    if (
      !hasSignOutLink &&
      /\b(?:sign\s+in\s+to\s+(?:your\s+)?(?:rsi|roberts\s+space\s+industries|account)|please\s+sign\s+in|log\s+in\s+to\s+continue|two[-\s]?step\s+authentication)\b/i.test(
        bodyText
      )
    ) {
      return true;
    }
    return false;
  };

  const emitProgress = (page) => {
    try {
      if (typeof chrome !== 'undefined' && chrome.runtime && typeof chrome.runtime.sendMessage === 'function') {
        const res = chrome.runtime.sendMessage({
          type: 'hangar-scan-progress',
          page,
          shipsFound: mergedByKey.size,
        });
        if (res && typeof res.catch === 'function') {
          res.catch(() => {});
        }
      }
    } catch {}
  };

  if (overrideDocs) {
    const docs = Array.isArray(overrideDocs) ? overrideDocs : [overrideDocs];
    let totalBlocks = 0;
    let prevSignature = '';
    let pagesScanned = 0;
    let truncated = false;
    let authRequired = false;

    for (let idx = 0; idx < docs.length && idx < MAX_PAGES; idx++) {
      const pageResult = extractFromDoc(docs[idx]);
      if (pageResult.rawBlockCount === 0 && pageResult.entries.length === 0) {
        if (detectAuthRequired(docs[idx])) authRequired = true;
        if (idx === 0) pagesScanned = 1;
        break;
      }
      if (idx > 0 && pageResult.pageSignature && pageResult.pageSignature === prevSignature) {
        break;
      }
      totalBlocks += pageResult.rawBlockCount;
      mergeEntries(pageResult.entries);
      prevSignature = pageResult.pageSignature;
      pagesScanned = idx + 1;
      emitProgress(pagesScanned);
      if (idx + 1 === MAX_PAGES) {
        truncated = true;
      }
    }

    if (mergedByKey.size > 0) {
      authRequired = false;
    } else if (totalBlocks === 0 && !authRequired && docs.some((d) => detectAuthRequired(d))) {
      authRequired = true;
    }

    return {
      ships: Array.from(mergedByKey.values()),
      pagesScanned: pagesScanned || docs.length,
      totalBlocks,
      authRequired,
      truncated,
    };
  }

  const alreadyOnPage1 =
    !window.location.search || /[?&]page=1(&|$)/.test(window.location.search);

  const initial = extractFromDoc(document);
  mergeEntries(initial.entries);
  if (alreadyOnPage1) {
    emitProgress(1);
  }

  let totalBlocks = alreadyOnPage1 ? initial.rawBlockCount : 0;
  let pagesScanned = alreadyOnPage1 ? 1 : 0;
  let prevSignature = alreadyOnPage1 ? initial.pageSignature : '';
  let authRequired = false;
  let truncated = false;
  const basePath = window.location.pathname.replace(/\/$/, '');

  const shouldFetchPages = !(
    alreadyOnPage1 &&
    initial.rawBlockCount === 0 &&
    initial.entries.length === 0
  );

  if (shouldFetchPages) {
    const startPage = alreadyOnPage1 ? 2 : 1;
    for (let page = startPage; page <= MAX_PAGES; page++) {
      const resp = await fetch(`${basePath}?page=${page}`, { credentials: 'include' });
      if (!resp.ok) {
        if (resp.status === 401 || resp.status === 403) {
          authRequired = true;
        }
        break;
      }
      if (detectAuthRequired(null, resp.url)) {
        authRequired = true;
        break;
      }
      const html = await resp.text();
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const pageResult = extractFromDoc(doc);
      if (pageResult.rawBlockCount === 0 && pageResult.entries.length === 0) {
        if (detectAuthRequired(doc, resp.url)) {
          authRequired = true;
        }
        break;
      }
      if (page > 1 && pageResult.pageSignature && pageResult.pageSignature === prevSignature) {
        break;
      }
      totalBlocks += pageResult.rawBlockCount;
      mergeEntries(pageResult.entries);
      prevSignature = pageResult.pageSignature;
      pagesScanned = page;
      emitProgress(page);
      if (page === MAX_PAGES) {
        truncated = true;
      }
    }
  }

  if (!alreadyOnPage1 && pagesScanned === 0) {
    totalBlocks = initial.rawBlockCount;
    pagesScanned = 1;
  }

  if (mergedByKey.size > 0) {
    authRequired = false;
  } else if (totalBlocks === 0 && !authRequired && detectAuthRequired(document, window.location.href)) {
    authRequired = true;
  }

  return {
    ships: Array.from(mergedByKey.values()),
    pagesScanned,
    totalBlocks,
    authRequired,
    truncated,
  };
}

if (typeof document !== 'undefined' && document.getElementById('status')) {
  const statusEl = document.getElementById('status');
  const versionEl = document.getElementById('ext-version');

  const step1El = document.getElementById('step-1');
  const step1BadgeEl = document.getElementById('step-1-badge');
  const step2El = document.getElementById('step-2');
  const step2BadgeEl = document.getElementById('step-2-badge');
  const stepPromptEl = document.getElementById('step-prompt');

  const btnOpenRsi = document.getElementById('btn-open-rsi');
  const btnSyncWeb = document.getElementById('btn-sync-web');

  const scanProgressEl = document.getElementById('scan-progress');
  const scanProgressFillEl = document.getElementById('scan-progress-fill');

  const toggleShipsOnlyEl = document.getElementById('toggle-ships-only');
  const shipsOnlySubEl = document.getElementById('ships-only-sub');

  const targetWebEl = document.getElementById('target-web');
  const targetWebHostEl = document.getElementById('target-web-host');
  const targetWebStateEl = document.getElementById('target-web-state');

  const targetGlassBtn = document.getElementById('target-glass');
  const targetGlassNameEl = document.getElementById('target-glass-name');
  const targetGlassStateEl = document.getElementById('target-glass-state');

  const glassHelpBarEl = document.getElementById('glass-help-bar');
  const glassHelpTextEl = document.getElementById('glass-help-text');
  const btnGetGlass = document.getElementById('btn-get-glass');

  const deltaCard = document.getElementById('delta-card');
  const snapshotTimeEl = document.getElementById('snapshot-time');
  const snapshotDeltaEl = document.getElementById('snapshot-delta');
  const kpiHullsEl = document.getElementById('kpi-hulls');
  const kpiLtiEl = document.getElementById('kpi-lti');
  const kpiNamedEl = document.getElementById('kpi-named');
  const kpiMultiEl = document.getElementById('kpi-multi');
  const deltaDetail = document.getElementById('delta-detail');
  const rosterDetailsEl = document.getElementById('roster-details');
  const rosterCountPillEl = document.getElementById('roster-count-pill');
  const rosterListEl = document.getElementById('roster-list');

  const exportPillEl = document.getElementById('export-pill');
  const exportHintEl = document.getElementById('export-hint');
  const btnCsv = document.getElementById('btn-csv');
  const btnJson = document.getElementById('btn-json');

  const customUrlPillEl = document.getElementById('custom-url-pill');
  const customUrlInput = document.getElementById('custom-url-input');
  const btnSaveUrl = document.getElementById('btn-save-url');
  const btnResetUrl = document.getElementById('btn-reset-url');

  let glassConnected = false;
  let glassState = 'checking'; // 'checking' | 'connected' | 'synced' | 'syncing' | 'offline' | 'failed'
  let isOnHangar = false;
  let tabChecked = false;
  let isBusy = false;
  let isScanning = false;
  let hasFreshSessionScan = false;
  let shipsOnly = true;
  let lastScannedShips = null;
  let lastScanMeta = null;
  let progressHideTimer = null;
  let targetSite = resolveTargetSite('');
  let activeProfileOrg = '';

  function updateShipsOnlyUi() {
    if (toggleShipsOnlyEl) {
      toggleShipsOnlyEl.checked = shipsOnly;
    }
    if (shipsOnlySubEl) {
      shipsOnlySubEl.textContent = shipsOnly
        ? 'Skips armor, paints, flair & models'
        : 'Includes gear, paints & flair (exports)';
    }
  }

  function getActiveOrgId() {
    return activeProfileOrg || resolveOrgIdForTarget(targetSite);
  }

  function getScanStorageKey() {
    return activeProfileOrg ? `${LAST_SCAN_KEY}:${activeProfileOrg}` : LAST_SCAN_KEY;
  }

  function getSummaryStorageKey() {
    return activeProfileOrg ? `${LAST_SUMMARY_KEY}:${activeProfileOrg}` : LAST_SUMMARY_KEY;
  }

  if (versionEl) {
    versionEl.textContent = `v${getExtensionVersion()}`;
  }
  if (targetGlassNameEl) {
    targetGlassNameEl.textContent = GLASS_LABEL;
  }
  if (targetGlassBtn) {
    targetGlassBtn.title = `Automatically syncs to ${GLASS_LABEL} when running on your PC`;
  }
  if (glassHelpTextEl) {
    glassHelpTextEl.textContent = `${GLASS_LABEL} not running on :47110.`;
  }

  function setStatus(message, tone = 'info') {
    statusEl.textContent = message;
    statusEl.classList.remove('status-warn', 'status-error', 'status-ok');
    if (tone === 'warn') statusEl.classList.add('status-warn');
    else if (tone === 'error') statusEl.classList.add('status-error');
    else if (tone === 'ok') statusEl.classList.add('status-ok');
  }

  function setProgress(percent, scanning = false) {
    if (!scanProgressEl || !scanProgressFillEl) return;
    if (progressHideTimer) {
      clearTimeout(progressHideTimer);
      progressHideTimer = null;
    }
    const clamped = Math.max(0, Math.min(100, Math.round(percent)));
    scanProgressEl.classList.remove('hidden');
    scanProgressEl.setAttribute('aria-valuenow', String(clamped));
    scanProgressFillEl.style.width = `${clamped}%`;
    scanProgressFillEl.classList.toggle('is-scanning', Boolean(scanning));
  }

  function hideProgress(delayMs = 0) {
    if (!scanProgressEl || !scanProgressFillEl) return;
    if (progressHideTimer) {
      clearTimeout(progressHideTimer);
      progressHideTimer = null;
    }
    const doHide = () => {
      scanProgressEl.classList.add('hidden');
      scanProgressEl.setAttribute('aria-valuenow', '0');
      scanProgressFillEl.style.width = '0%';
      scanProgressFillEl.classList.remove('is-scanning');
    };
    if (delayMs > 0) {
      progressHideTimer = setTimeout(doHide, delayMs);
    } else {
      doHide();
    }
  }

  function updateStepper(stage) {
    if (!step1El || !step2El || !step1BadgeEl || !step2BadgeEl || !stepPromptEl) return;
    step1El.classList.remove('active', 'done');
    step2El.classList.remove('active', 'done');

    if (stage === 'off-rsi') {
      step1El.classList.add('active');
      step1BadgeEl.textContent = '1';
      step2BadgeEl.textContent = '2';
      stepPromptEl.textContent = 'Open your RSI My Hangar tab to start syncing.';
    } else if (stage === 'on-rsi') {
      step1El.classList.add('done');
      step1BadgeEl.textContent = '✓';
      step2El.classList.add('active');
      step2BadgeEl.textContent = '2';
      stepPromptEl.textContent = 'RSI My Hangar ready — sync to web & desktop below.';
    } else if (stage === 'synced') {
      step1El.classList.add('done');
      step1BadgeEl.textContent = '✓';
      step2El.classList.add('done');
      step2BadgeEl.textContent = '✓';
      stepPromptEl.textContent = 'Fleet synced — re-sync anytime after hangar changes.';
    } else {
      step1BadgeEl.textContent = '1';
      step2BadgeEl.textContent = '2';
      stepPromptEl.textContent = 'Checking active tab…';
    }
  }

  function setWebTargetState(state, label) {
    if (targetWebHostEl) {
      targetWebHostEl.textContent = targetSite.host;
    }
    if (targetWebEl) {
      targetWebEl.dataset.state = state;
    }
    if (targetWebStateEl) {
      if (label) {
        targetWebStateEl.textContent = label;
      } else if (state === 'syncing') {
        targetWebStateEl.textContent = 'Syncing…';
      } else if (state === 'synced') {
        targetWebStateEl.textContent = 'Synced ✓';
      } else {
        targetWebStateEl.textContent = 'Ready';
      }
    }
  }

  function setGlassTargetState(state, customLabel) {
    glassState = state;
    glassConnected = state === 'connected' || state === 'synced';
    if (!targetGlassBtn || !targetGlassStateEl) return;
    targetGlassBtn.dataset.state = state;

    if (customLabel) {
      targetGlassStateEl.textContent = customLabel;
    } else if (state === 'checking') {
      targetGlassStateEl.textContent = 'Checking…';
    } else if (state === 'connected') {
      targetGlassStateEl.textContent = 'Connected · :47110';
    } else if (state === 'synced') {
      targetGlassStateEl.textContent = 'Synced · :47110';
    } else if (state === 'syncing') {
      targetGlassStateEl.textContent = 'Pushing…';
    } else if (state === 'failed') {
      targetGlassStateEl.textContent = 'Failed — Retry ↻';
    } else {
      targetGlassStateEl.textContent = 'Not running · Re-check';
    }

    if (state === 'connected' || state === 'synced') {
      targetGlassBtn.title = `Open ${GLASS_LABEL} (${GLASS_LOCAL_BASE})`;
      if (glassHelpBarEl) glassHelpBarEl.classList.add('hidden');
    } else if (state === 'failed') {
      targetGlassBtn.title = `Retry pushing scanned fleet to ${GLASS_LABEL}`;
    } else {
      targetGlassBtn.title = `Click to re-check ${GLASS_LABEL} on :47110`;
    }
  }

  function updateDisclosurePills() {
    const cachedCount = Array.isArray(lastScannedShips) ? lastScannedShips.length : 0;

    if (exportPillEl) {
      exportPillEl.classList.remove('ok', 'accent');
      if (isOnHangar) {
        exportPillEl.textContent = 'On RSI';
        exportPillEl.classList.add('ok');
      } else if (cachedCount > 0) {
        exportPillEl.textContent = `${cachedCount} cached`;
        exportPillEl.classList.add('accent');
      } else {
        exportPillEl.textContent = 'No cache';
      }
    }

    if (exportHintEl) {
      if (isOnHangar) {
        exportHintEl.textContent = 'Exports directly from your active RSI My Hangar tab.';
      } else if (cachedCount > 0) {
        exportHintEl.textContent = `Ready for 1-click export of ${cachedCount} cached ${cachedCount === 1 ? 'ship' : 'ships'} from your last sync.`;
      } else {
        exportHintEl.textContent = 'Sync on RSI My Hangar once to enable offline CSV and JSON exports.';
      }
    }

    if (customUrlPillEl) {
      customUrlPillEl.classList.toggle('accent', Boolean(targetSite.isCustom));
      customUrlPillEl.textContent = targetSite.isCustom ? 'Custom' : 'Default';
    }
  }

  function syncControlStates() {
    const hasCachedShips = Array.isArray(lastScannedShips) && lastScannedShips.length > 0;
    const canExport = isOnHangar || hasCachedShips;

    if (btnSyncWeb) {
      btnSyncWeb.disabled = isBusy || !isOnHangar;
      btnSyncWeb.classList.toggle('is-busy', isBusy);
      btnSyncWeb.textContent = isBusy ? 'Syncing Hangar…' : 'Sync Hangar Now';
    }
    if (btnCsv) {
      btnCsv.disabled = isBusy || !canExport;
      btnCsv.classList.toggle('is-busy', isBusy);
    }
    if (btnJson) {
      btnJson.disabled = isBusy || !canExport;
      btnJson.classList.toggle('is-busy', isBusy);
    }
    if (targetGlassBtn) {
      targetGlassBtn.disabled = isBusy;
    }
    if (toggleShipsOnlyEl) {
      toggleShipsOnlyEl.disabled = isBusy;
    }

    updateDisclosurePills();
  }

  function setBusy(busy) {
    isBusy = Boolean(busy);
    syncControlStates();
  }

  function renderRosterPreview(ships) {
    if (!rosterDetailsEl || !rosterListEl || !rosterCountPillEl) return;
    if (!Array.isArray(ships) || ships.length === 0) {
      rosterDetailsEl.classList.add('hidden');
      rosterListEl.textContent = '';
      return;
    }

    const grouped = groupShipsForPreview(ships);
    rosterListEl.textContent = '';

    const frag = document.createDocumentFragment();
    for (const row of grouped) {
      const li = document.createElement('li');
      li.className = 'roster-item';

      const info = document.createElement('div');
      info.className = 'roster-ship-info';

      const title = document.createElement('div');
      title.className = 'roster-ship-name';
      title.appendChild(document.createTextNode(row.name));
      if (row.count > 1) {
        const qty = document.createElement('span');
        qty.className = 'roster-qty';
        qty.textContent = `×${row.count}`;
        title.appendChild(qty);
      }
      info.appendChild(title);

      if (row.customName) {
        const sub = document.createElement('div');
        sub.className = 'roster-custom-name';
        sub.textContent = `“${row.customName}”`;
        info.appendChild(sub);
      }

      const badges = document.createElement('div');
      badges.className = 'roster-badges';
      if (row.insurance) {
        const insBadge = document.createElement('span');
        insBadge.className = row.insurance === 'LTI' ? 'ship-badge lti' : 'ship-badge';
        insBadge.textContent = row.insurance;
        badges.appendChild(insBadge);
      }
      if (row.warbond) {
        const wbBadge = document.createElement('span');
        wbBadge.className = 'ship-badge wb';
        wbBadge.textContent = 'WB';
        badges.appendChild(wbBadge);
      }

      li.appendChild(info);
      if (badges.childNodes.length > 0) {
        li.appendChild(badges);
      }
      frag.appendChild(li);
    }

    rosterListEl.appendChild(frag);
    rosterCountPillEl.textContent = `${ships.length} ${ships.length === 1 ? 'hull' : 'hulls'}`;
    rosterDetailsEl.classList.remove('hidden');
  }

  function renderFleetSnapshot(snapshot) {
    if (!deltaCard || !snapshot) return;
    const ships = Array.isArray(snapshot.ships) ? snapshot.ships : null;

    let total = Number.isFinite(snapshot.total) ? snapshot.total : null;
    let ltiCount = Number.isFinite(snapshot.ltiCount) ? snapshot.ltiCount : null;
    let namedCount = Number.isFinite(snapshot.namedCount) ? snapshot.namedCount : null;
    let multiCount = Number.isFinite(snapshot.multiCount) ? snapshot.multiCount : null;

    if (ships && (total === null || multiCount === null)) {
      const recomputed = computeHangarDelta(ships, null);
      total = recomputed.total;
      ltiCount = recomputed.ltiCount;
      namedCount = recomputed.namedCount;
      multiCount = recomputed.multiCount;
    }

    if (total === null) {
      // Legacy summary fallback (pre-v2.2 without numeric fields)
      const hullMatch = String(snapshot.metricsText || '').match(/(\d+)\s+hulls?/i);
      const ltiMatch = String(snapshot.metricsText || '').match(/(\d+)\s+LTI/i);
      const namedMatch = String(snapshot.metricsText || '').match(/(\d+)\s+named/i);
      total = hullMatch ? parseInt(hullMatch[1], 10) : 0;
      ltiCount = ltiMatch ? parseInt(ltiMatch[1], 10) : 0;
      namedCount = namedMatch ? parseInt(namedMatch[1], 10) : 0;
      multiCount = 0;
    }

    const rel = formatRelativeTime(snapshot.scannedAt);
    if (snapshotTimeEl) {
      snapshotTimeEl.textContent = rel ? `Last Sync · ${rel}` : 'Last Sync';
    }

    if (snapshotDeltaEl) {
      const badgeText = snapshot.deltaBadge || 'Up to date';
      const tone = snapshot.deltaTone || 'neutral';
      snapshotDeltaEl.textContent = badgeText;
      snapshotDeltaEl.classList.remove('neutral', 'warn');
      if (tone === 'neutral') snapshotDeltaEl.classList.add('neutral');
      else if (tone === 'warn') snapshotDeltaEl.classList.add('warn');
    }

    if (kpiHullsEl) kpiHullsEl.textContent = String(total);
    if (kpiLtiEl) kpiLtiEl.textContent = String(ltiCount || 0);
    if (kpiNamedEl) kpiNamedEl.textContent = String(namedCount || 0);
    if (kpiMultiEl) kpiMultiEl.textContent = String(multiCount || 0);

    if (deltaDetail) {
      deltaDetail.textContent = snapshot.detailText || '';
      deltaDetail.classList.toggle('hidden', !snapshot.detailText);
    }

    renderRosterPreview(ships);
    deltaCard.classList.remove('hidden');
  }

  function recordScanAndRenderDelta(ships) {
    let prevNames = null;
    try {
      const rawPrev = localStorage.getItem(getScanStorageKey());
      if (rawPrev) {
        const parsed = JSON.parse(rawPrev);
        if (Array.isArray(parsed)) {
          prevNames = parsed;
        } else if (parsed && Array.isArray(parsed.names)) {
          prevNames = parsed.names;
        }
      }
    } catch {}

    const delta = computeHangarDelta(ships, prevNames);
    const scannedAt = new Date().toISOString();
    const snapshot = {
      total: delta.total,
      ltiCount: delta.ltiCount,
      namedCount: delta.namedCount,
      multiCount: delta.multiCount,
      deltaBadge: delta.deltaBadge,
      deltaTone: delta.deltaTone,
      metricsText: delta.metricsText,
      detailText: delta.detailText,
      scannedAt,
      ships,
    };

    renderFleetSnapshot(snapshot);

    try {
      localStorage.setItem(getScanStorageKey(), JSON.stringify(ships.map((s) => s.name)));
      localStorage.setItem(getSummaryStorageKey(), JSON.stringify(snapshot));
    } catch {}

    return delta;
  }

  async function probeLocalGlass() {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1200);
    let connected = false;
    try {
      const res = await fetch(`${GLASS_LOCAL_BASE}/api/snapshot`, {
        method: 'GET',
        signal: controller.signal,
      });
      connected = res.ok;
    } catch {
      connected = false;
    } finally {
      clearTimeout(timer);
    }
    setGlassTargetState(connected ? 'connected' : 'offline');
    return connected;
  }

  async function pushToLocalGlass(ships) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    try {
      const res = await fetch(`${GLASS_LOCAL_BASE}/api/fleet/import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ships,
          source: 'rsi-hangar-sync',
          replaceSource: true,
          org: getActiveOrgId(),
        }),
        signal: controller.signal,
      });
      return res.ok;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  async function getActiveTab() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    return tab;
  }

  function isRsiHangarUrl(url) {
    return /^https:\/\/(www\.)?robertsspaceindustries\.com\/([a-z]{2}(-[a-z]{2})?\/)?account\/pledges/i.test(
      String(url || '')
    );
  }

  function describeEmptyScan(scanResult) {
    if (scanResult?.authRequired) {
      return {
        message: 'RSI sign-in required — sign in to your RSI account, reload My Hangar, and try again.',
        tone: 'error',
      };
    }
    if (scanResult?.totalBlocks > 0) {
      const count = scanResult.totalBlocks;
      return {
        message: `Scanned ${count} ${count === 1 ? 'pledge' : 'pledges'}, but no ships were found (only non-ship items such as paints, flair, or upgrades).`,
        tone: 'warn',
      };
    }
    return {
      message: 'Your RSI My Hangar appears empty — no ship pledges were found.',
      tone: 'warn',
    };
  }

  if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage?.addListener) {
    chrome.runtime.onMessage.addListener((message) => {
      if (!isScanning || !message || message.type !== 'hangar-scan-progress') return;
      const page = Number(message.page) || 1;
      const shipsFound = Number(message.shipsFound) || 0;
      const pct = Math.min(82, 16 + Math.round(66 * (1 - Math.exp(-page / 4))));
      setProgress(pct, true);
      setStatus(
        `Scanning page ${page}… · ${shipsFound} ${shipsFound === 1 ? 'hull' : 'hulls'} found`,
        'info'
      );
    });
  }

  async function checkTabState() {
    try {
      const tab = await getActiveTab();
      isOnHangar = isRsiHangarUrl(tab?.url);
      tabChecked = true;
      btnOpenRsi.classList.toggle('hidden', isOnHangar);
      btnSyncWeb.classList.toggle('hidden', !isOnHangar);
      updateStepper(isOnHangar ? 'on-rsi' : 'off-rsi');
      syncControlStates();
      setStatus(
        isOnHangar
          ? 'RSI My Hangar detected — click Sync Hangar Now.'
          : 'Open your RSI My Hangar tab first, then click this icon again to sync.',
        'info'
      );
    } catch {
      isOnHangar = false;
      tabChecked = true;
      btnOpenRsi.classList.remove('hidden');
      btnSyncWeb.classList.add('hidden');
      updateStepper('off-rsi');
      syncControlStates();
      setStatus('Open robertsspaceindustries.com/account/pledges first.', 'info');
    }
  }

  async function scanActiveHangarTab() {
    const tab = await getActiveTab();
    if (!tab?.id || !isRsiHangarUrl(tab.url)) {
      throw new Error('Please open https://robertsspaceindustries.com/account/pledges first.');
    }

    isScanning = true;
    setProgress(12, true);
    setStatus('Scanning page 1…', 'info');

    try {
      const [{ result }] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: injectedHangarScanner,
        args: [null, { shipsOnly }],
      });

      return (
        result || {
          ships: [],
          pagesScanned: 0,
          totalBlocks: 0,
          authRequired: false,
          truncated: false,
        }
      );
    } finally {
      isScanning = false;
    }
  }

  function downloadFile(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function getShipsForExport() {
    if (isOnHangar) {
      if (hasFreshSessionScan && Array.isArray(lastScannedShips) && lastScannedShips.length > 0) {
        return {
          ships: lastScannedShips,
          truncated: Boolean(lastScanMeta?.truncated),
          fromCache: false,
        };
      }
      const scanResult = await scanActiveHangarTab();
      const { ships, pagesScanned, truncated } = scanResult;
      if (ships.length === 0) {
        hideProgress();
        const emptyInfo = describeEmptyScan(scanResult);
        setStatus(emptyInfo.message, emptyInfo.tone);
        return null;
      }
      lastScannedShips = ships;
      lastScanMeta = { pagesScanned, truncated: Boolean(truncated) };
      hasFreshSessionScan = true;
      recordScanAndRenderDelta(ships);
      setProgress(100, false);
      hideProgress(500);
      return { ships, truncated: Boolean(truncated), fromCache: false };
    }

    if (Array.isArray(lastScannedShips) && lastScannedShips.length > 0) {
      return { ships: lastScannedShips, truncated: false, fromCache: true };
    }

    setStatus('Sync on RSI My Hangar once to export CSV / JSON.', 'info');
    return null;
  }

  btnOpenRsi.addEventListener('click', () => {
    chrome.tabs.create({ url: RSI_HANGAR_URL });
  });

  if (btnGetGlass) {
    btnGetGlass.addEventListener('click', () => {
      chrome.tabs.create({ url: `${targetSite.origin}/glass` });
    });
  }

  if (targetGlassBtn) {
    targetGlassBtn.addEventListener('click', async () => {
      if (isBusy) return;

      if (glassState === 'connected' || glassState === 'synced') {
        chrome.tabs.create({ url: `${GLASS_LOCAL_BASE}/?skin=${encodeURIComponent(getActiveOrgId())}` });
        return;
      }

      if (glassState === 'failed' && Array.isArray(lastScannedShips) && lastScannedShips.length > 0) {
        setBusy(true);
        setGlassTargetState('syncing');
        setProgress(60, true);
        setStatus(`Retrying ${GLASS_LABEL} sync…`, 'info');
        try {
          const pushed = await pushToLocalGlass(lastScannedShips);
          if (pushed) {
            setGlassTargetState('synced');
            setProgress(100, false);
            hideProgress(650);
            const truncNote = lastScanMeta?.truncated
              ? ' Note: 50-page scan cap was reached; some pledges may be omitted.'
              : '';
            setStatus(
              `Synced ${lastScannedShips.length} ships to ${GLASS_LABEL}!${truncNote}`,
              lastScanMeta?.truncated ? 'warn' : 'ok'
            );
          } else {
            setGlassTargetState('failed');
            hideProgress();
            if (glassHelpBarEl) glassHelpBarEl.classList.remove('hidden');
            setStatus(
              `${GLASS_LABEL} still did not respond on 127.0.0.1:47110. Start ${GLASS_LABEL} and click Retry.`,
              'warn'
            );
          }
        } finally {
          setBusy(false);
        }
        return;
      }

      setBusy(true);
      setGlassTargetState('checking');
      setStatus(`Checking ${GLASS_LABEL} on :47110…`, 'info');
      try {
        const connected = await probeLocalGlass();
        if (connected) {
          if (glassHelpBarEl) glassHelpBarEl.classList.add('hidden');
          setStatus(`${GLASS_LABEL} connected on :47110.`, 'ok');
        } else {
          if (glassHelpBarEl) glassHelpBarEl.classList.remove('hidden');
          setStatus(
            `${GLASS_LABEL} is not running on :47110 — web sync still works normally.`,
            'info'
          );
        }
      } finally {
        setBusy(false);
      }
    });
  }

  if (btnSaveUrl && customUrlInput) {
    const saveCustomUrl = () => {
      const raw = customUrlInput.value.trim();
      const validation = validateCustomUrl(raw);
      if (!validation.valid) {
        setStatus(validation.error, 'error');
        customUrlInput.focus();
        return;
      }
      try {
        if (validation.url) localStorage.setItem(CUSTOM_URL_KEY, validation.url);
        else localStorage.removeItem(CUSTOM_URL_KEY);
      } catch {}
      customUrlInput.value = validation.url;
      targetSite = resolveTargetSite(validation.url);
      setWebTargetState('ready');
      updateDisclosurePills();
      setStatus(`Destination set to ${targetSite.host}.`, 'ok');
    };

    btnSaveUrl.addEventListener('click', saveCustomUrl);
    customUrlInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        saveCustomUrl();
      }
    });
  }

  if (btnResetUrl && customUrlInput) {
    btnResetUrl.addEventListener('click', () => {
      customUrlInput.value = '';
      try {
        localStorage.removeItem(CUSTOM_URL_KEY);
      } catch {}
      targetSite = resolveTargetSite('');
      setWebTargetState('ready');
      updateDisclosurePills();
      setStatus(`Reset destination to ${targetSite.host}.`, 'ok');
    });
  }

  btnSyncWeb.addEventListener('click', async () => {
    setBusy(true);
    setWebTargetState('syncing');
    try {
      const scanResult = await scanActiveHangarTab();
      const { ships, pagesScanned, truncated } = scanResult;
      if (ships.length === 0) {
        hideProgress();
        setWebTargetState('ready');
        const emptyInfo = describeEmptyScan(scanResult);
        setStatus(emptyInfo.message, emptyInfo.tone);
        return;
      }

      lastScannedShips = ships;
      lastScanMeta = { pagesScanned, truncated: Boolean(truncated) };
      hasFreshSessionScan = true;
      recordScanAndRenderDelta(ships);

      const hashPayload = encodeImportPayload(ships);

      const attemptedGlass = glassConnected;
      let pushedGlass = false;
      if (attemptedGlass) {
        setProgress(88, false);
        setGlassTargetState('syncing');
        setStatus(`Pushing ${ships.length} hulls to ${GLASS_LABEL}…`, 'info');
        pushedGlass = await pushToLocalGlass(ships);
      }

      const glassFailed = attemptedGlass && !pushedGlass;
      setProgress(95, false);
      setStatus(`Opening ${targetSite.host}…`, 'info');

      const pageLabel = `${pagesScanned} ${pagesScanned === 1 ? 'page' : 'pages'}`;
      const truncSuffix = truncated
        ? ' Warning: 50-page scan limit reached — some pledges may not be included.'
        : '';

      setWebTargetState('synced');
      if (pushedGlass) {
        setGlassTargetState('synced');
      } else if (glassFailed) {
        setGlassTargetState('failed');
        if (glassHelpBarEl) glassHelpBarEl.classList.remove('hidden');
      }
      updateStepper('synced');
      setProgress(100, false);
      hideProgress(700);

      if (glassFailed) {
        setStatus(
          `Synced ${ships.length} ships (${pageLabel}) to ${targetSite.host}, but ${GLASS_LABEL} did not respond. Click the Desktop card to retry.${truncSuffix}`,
          'warn'
        );
        await chrome.tabs.create({ url: `${targetSite.url}${hashPayload}`, active: false });
      } else if (truncated) {
        setStatus(
          pushedGlass
            ? `Synced ${ships.length} ships (${pageLabel}) to ${targetSite.host} + ${GLASS_LABEL} (opened in background tab).${truncSuffix}`
            : `Synced ${ships.length} ships (${pageLabel}) to ${targetSite.host} (opened in background tab).${truncSuffix}`,
          'warn'
        );
        await chrome.tabs.create({ url: `${targetSite.url}${hashPayload}`, active: false });
      } else {
        setStatus(
          pushedGlass
            ? `Synced ${ships.length} ships (${pageLabel}) to ${targetSite.host} + ${GLASS_LABEL}!`
            : `Synced ${ships.length} ships (${pageLabel}) to ${targetSite.host}!`,
          'ok'
        );
        await chrome.tabs.create({ url: `${targetSite.url}${hashPayload}`, active: true });
      }
    } catch (err) {
      hideProgress();
      setWebTargetState('ready');
      setStatus(err.message || 'Scan failed.', 'error');
    } finally {
      setBusy(false);
    }
  });

  btnCsv.addEventListener('click', async () => {
    setBusy(true);
    try {
      const exportData = await getShipsForExport();
      if (!exportData) return;
      const { ships, truncated, fromCache } = exportData;
      const csv = buildCsvContent(ships);
      const filename = `${targetSite.filePrefix}.csv`;
      downloadFile(filename, csv, 'text/csv;charset=utf-8');
      if (truncated) {
        setStatus(
          `Exported ${ships.length} ships to ${filename}. Warning: 50-page scan limit reached — some pledges may not be included.`,
          'warn'
        );
      } else {
        setStatus(
          fromCache
            ? `Exported ${ships.length} cached ships to ${filename}`
            : `Exported ${ships.length} ships to ${filename}`,
          'ok'
        );
      }
    } catch (err) {
      hideProgress();
      setStatus(err.message || 'Export failed.', 'error');
    } finally {
      setBusy(false);
    }
  });

  btnJson.addEventListener('click', async () => {
    setBusy(true);
    try {
      const exportData = await getShipsForExport();
      if (!exportData) return;
      const { ships, truncated, fromCache } = exportData;
      const filename = `${targetSite.filePrefix}.json`;
      downloadFile(
        filename,
        JSON.stringify(
          {
            exportedAt: new Date().toISOString(),
            source: EXPORT_SOURCE_ID,
            version: getExtensionVersion(),
            ships,
          },
          null,
          2
        ),
        'application/json;charset=utf-8'
      );
      if (truncated) {
        setStatus(
          `Exported ${ships.length} ships to ${filename}. Warning: 50-page scan limit reached — some pledges may not be included.`,
          'warn'
        );
      } else {
        setStatus(
          fromCache
            ? `Exported ${ships.length} cached ships to ${filename}`
            : `Exported ${ships.length} ships to ${filename}`,
          'ok'
        );
      }
    } catch (err) {
      hideProgress();
      setStatus(err.message || 'Export failed.', 'error');
    } finally {
      setBusy(false);
    }
  });

  function initGamepadNavigation() {
    if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return;

    let rafId = 0;
    let prevDir = 0;
    let prevA = false;
    let prevB = false;
    let lastNavAt = 0;

    const getFocusableControls = () =>
      Array.from(document.querySelectorAll('button, summary, input[type="url"], input[type="checkbox"], a[href]')).filter((el) => {
        if (el.disabled) return false;
        if (el.classList.contains('hidden') || el.closest('.hidden')) return false;
        const parentDetails = el.closest('details');
        if (parentDetails && !parentDetails.open && el.tagName !== 'SUMMARY') return false;
        if (el.offsetParent === null && getComputedStyle(el).position !== 'fixed') return false;
        return true;
      });

    const moveFocus = (delta) => {
      const controls = getFocusableControls();
      if (controls.length === 0) return;
      const idx = controls.indexOf(document.activeElement);
      const nextIdx =
        idx === -1
          ? delta > 0
            ? 0
            : controls.length - 1
          : (idx + delta + controls.length) % controls.length;
      const target = controls[nextIdx];
      target.focus();
      if (typeof target.scrollIntoView === 'function') {
        target.scrollIntoView({ block: 'nearest' });
      }
    };

    const getActiveGamepad = () => {
      try {
        const pads = navigator.getGamepads();
        if (!pads) return null;
        for (const pad of pads) {
          if (pad && pad.connected) return pad;
        }
      } catch {}
      return null;
    };

    const poll = (now) => {
      const pad = getActiveGamepad();
      if (!pad) {
        rafId = 0;
        prevDir = 0;
        prevA = false;
        prevB = false;
        return;
      }

      const upPressed = Boolean(pad.buttons?.[12]?.pressed) || (pad.axes?.[1] ?? 0) < -0.55;
      const downPressed = Boolean(pad.buttons?.[13]?.pressed) || (pad.axes?.[1] ?? 0) > 0.55;
      const dir = upPressed && !downPressed ? -1 : downPressed && !upPressed ? 1 : 0;

      if (dir !== 0 && (dir !== prevDir || now - lastNavAt >= 240)) {
        moveFocus(dir);
        lastNavAt = now;
      }
      prevDir = dir;

      const aPressed = Boolean(pad.buttons?.[0]?.pressed);
      if (aPressed && !prevA) {
        const controls = getFocusableControls();
        const active = document.activeElement;
        if (!controls.includes(active)) {
          if (controls[0]) controls[0].focus();
        } else if (active.tagName === 'BUTTON' || active.tagName === 'SUMMARY' || active.tagName === 'A') {
          active.click();
        } else if (active.tagName === 'INPUT') {
          if (active.type === 'checkbox') active.click();
          else active.focus();
        }
      }
      prevA = aPressed;

      const bPressed = Boolean(pad.buttons?.[1]?.pressed);
      if (bPressed && !prevB) {
        window.close();
        return;
      }
      prevB = bPressed;

      rafId = requestAnimationFrame(poll);
    };

    const startPolling = () => {
      if (!rafId && getActiveGamepad()) {
        rafId = requestAnimationFrame(poll);
      }
    };

    window.addEventListener('gamepadconnected', startPolling);
    window.addEventListener('gamepaddisconnected', () => {
      if (rafId && !getActiveGamepad()) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    });
    window.addEventListener('unload', () => {
      if (rafId) cancelAnimationFrame(rafId);
    });

    startPolling();
  }

  function hydrateActiveSummary() {
    lastScannedShips = null;
    if (deltaCard) deltaCard.classList.add('hidden');
    if (rosterDetailsEl) rosterDetailsEl.classList.add('hidden');
    try {
      const lastSummaryRaw = localStorage.getItem(getSummaryStorageKey());
      if (lastSummaryRaw) {
        const lastSummary = JSON.parse(lastSummaryRaw);
        if (lastSummary) {
          if (Array.isArray(lastSummary.ships) && lastSummary.ships.length > 0) {
            lastScannedShips = lastSummary.ships;
          }
          if (lastSummary.metricsText || Array.isArray(lastSummary.ships) || Number.isFinite(lastSummary.total)) {
            renderFleetSnapshot(lastSummary);
          }
        }
      }
    } catch {}
    syncControlStates();
  }

  if (toggleShipsOnlyEl) {
    toggleShipsOnlyEl.addEventListener('change', () => {
      shipsOnly = Boolean(toggleShipsOnlyEl.checked);
      hasFreshSessionScan = false;
      try {
        localStorage.setItem(SHIPS_ONLY_KEY, shipsOnly ? '1' : '0');
      } catch {}
      updateShipsOnlyUi();
      setStatus(
        shipsOnly
          ? 'Ships & vehicles only enabled — armor, paints, flair & models will be skipped on next sync.'
          : 'Full hangar mode enabled — cosmetics, armor & flair will be included in exports.',
        'info'
      );
    });
  }

  try {
    const savedShipsOnly = localStorage.getItem(SHIPS_ONLY_KEY);
    shipsOnly = savedShipsOnly === null ? true : savedShipsOnly !== '0';
    updateShipsOnlyUi();
    const savedCustomUrl = localStorage.getItem(CUSTOM_URL_KEY) || '';
    if (savedCustomUrl && customUrlInput) {
      customUrlInput.value = savedCustomUrl;
    }
    targetSite = resolveTargetSite(savedCustomUrl);
    hydrateActiveSummary();
  } catch {}

  window.__hangarSyncHost = {
    getActiveOrgId,
    setOrgProfile(profile) {
      if (!profile || !profile.id || !profile.fleetUrl) return;
      activeProfileOrg = profile.id;
      const customRaw = customUrlInput ? customUrlInput.value.trim() : '';
      targetSite = customRaw ? resolveTargetSite(customRaw) : resolveTargetSite(profile.fleetUrl);
      if (!customRaw) {
        targetSite = { ...targetSite, isCustom: false };
      }
      if (targetGlassNameEl && profile.glassLabel) {
        targetGlassNameEl.textContent = profile.glassLabel;
      }
      setWebTargetState('ready');
      hydrateActiveSummary();
      if (glassConnected) {
        void fetch(`${GLASS_LOCAL_BASE}/api/fleet/org`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ org: profile.id }),
        }).catch(() => {});
      }
    },
  };

  setWebTargetState('ready');
  setGlassTargetState('checking');
  updateStepper('checking');
  syncControlStates();
  probeLocalGlass();
  checkTabState();
  initGamepadNavigation();
  if (typeof window.__onHangarSyncHostReady === 'function') {
    window.__onHangarSyncHostReady(window.__hangarSyncHost);
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    DEFAULT_SITE_URL,
    GLASS_LABEL,
    TARGET_ORG_ID,
    resolveOrgIdForTarget,
    injectedHangarScanner,
    computeHangarDelta,
    normalizeShipKey,
    resolveTargetSite,
    validateCustomUrl,
    getExtensionVersion,
    encodeImportPayload,
    csvEscape,
    buildCsvContent,
    groupShipsForPreview,
    formatRelativeTime,
  };
}
