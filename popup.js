const DEFAULT_SITE_URL = 'https://www.certifleet.org/fleet';
const GLASS_LOCAL_BASE = 'http://127.0.0.1:47110';
const RSI_HANGAR_URL = 'https://robertsspaceindustries.com/account/pledges';
const CUSTOM_URL_KEY = 'certifleet:hangar-sync:custom-url';
const LAST_SCAN_KEY = 'certifleet:hangar-sync:last-scan';
const LAST_SUMMARY_KEY = 'certifleet:hangar-sync:last-summary';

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
      host,
      filePrefix: host.replace(/[^a-z0-9]+/gi, '-') + '-fleet',
    };
  }
  return {
    url: DEFAULT_SITE_URL,
    host: 'certifleet.org',
    filePrefix: 'certifleet-fleet',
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

  let deltaSegment = '';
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
    } else if (addedNames.length > 0) {
      deltaSegment = `+${addedNames.length} new`;
    } else if (removedCount > 0) {
      deltaSegment = `-${removedCount} removed`;
    } else {
      deltaSegment = '+0 new';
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
    addedCount: addedNames.length,
    removedCount,
    addedNames,
    metricsText: parts.join(' · '),
    detailText,
  };
}

/**
 * Self-contained function serialized into the RSI My Hangar tab via chrome.scripting.executeScript.
 * Optional `overrideDocs` parameter allows direct unit testing in Node without a browser tab.
 */
async function injectedHangarScanner(overrideDocs) {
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
    /\b(?:paints?|liver(?:y|ies)|skins?)\b/i,
    /\b(?:posters?|flair|troph(?:y|ies)|plush(?:ie|y)?|statuettes?|dioramas?|snowglobes?|pennants?|banners?)\b/i,
    /\btakuetsu\b/i,
    /\b(?:scale|miniature|collectible|display)\s+models?\b/i,
    /\bpuglisi\s+collection\b/i,
    /\blocker\s+from\s+another\s+universe\b/i,
    /\bspace\s+globe\b/i,
    /\b(?:holotable|jukebox|fishtank|workbench|patron\s+of\s+the\s+arts)\b/i,
    /\bdigital\s+goodies\b/i,
    /\bgoodies\s+pack\b/i,
    /^ship\s+upgrades?\s*[-–:]/i,
    /^upgrades?\s*[-–:]/i,
    /\bto\s+.+\s+upgrade(?:\s+edition|\s+warbond|\s+standard)?$/i,
    /\bccu\b/i,
    /^(?:subscribers?\s+exclusive|gear|merchandise|apparel|clothing|armor|weapons?|fps\s+weapons?|components?|add-ons)\s*[-–:]/i,
    /\b(?:t-shirt|hoodie|jacket|beanie|hat|pants|gloves|boots|undersuit|helmet|backpack|armor\s+set|flight\s+suit)\b/i,
    /\b(?:sniper\s+rifle|assault\s+rifle|smg|shotgun|pistol|lmg|grenade\s+launcher|medgun|multitool|multi-tool|combat\s+knife)\b/i,
    /\b(?:vip\s+ticket|citizencon\s+\d*\s*ticket|access\s+pass)\b/i,
  ];

  const isPackBonusTitle = (t) => PACK_BONUS_PATTERNS.some((re) => re.test(t));
  const isExplicitNonShipTitle = (t) => EXPLICIT_NON_SHIP_PATTERNS.some((re) => re.test(t));
  const isNonShipTitle = (t) => isPackBonusTitle(t) || isExplicitNonShipTitle(t);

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

        if (kind) {
          if (/insurance/i.test(kind)) continue;
          if (/\b(?:hangar|game|digital|manual|soundtrack|map|credits|uec|reservation)\b/i.test(kind)) {
            continue;
          }
          if (
            /\b(?:upgrade|weapon|component|decoration|skin|paint|livery|equipment|armor|armour|clothing|apparel|flair|poster|trophy|subscriber|merchandise|ticket)\b/i.test(
              kind
            ) ||
            !/\b(?:ship|vehicle|spacecraft|snub|gravlev|hover)\b/i.test(kind)
          ) {
            sawExplicitNonShipItem = true;
            continue;
          }
        }

        if (isPackBonusTitle(rawTitle)) continue;
        if (isExplicitNonShipTitle(rawTitle)) {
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
  const btnSyncWeb = document.getElementById('btn-sync-web');
  const btnOpenRsi = document.getElementById('btn-open-rsi');
  const btnRetryGlass = document.getElementById('btn-retry-glass');
  const btnCsv = document.getElementById('btn-csv');
  const btnJson = document.getElementById('btn-json');
  const exportHintEl = document.getElementById('export-hint');
  const glassPill = document.getElementById('glass-pill');
  const glassPillText = document.getElementById('glass-pill-text');
  const deltaCard = document.getElementById('delta-card');
  const deltaMetrics = document.getElementById('delta-metrics');
  const deltaDetail = document.getElementById('delta-detail');
  const customUrlInput = document.getElementById('custom-url-input');
  const btnSaveUrl = document.getElementById('btn-save-url');
  const btnResetUrl = document.getElementById('btn-reset-url');
  const versionEl = document.getElementById('ext-version');

  let glassConnected = false;
  let isOnHangar = false;
  let isBusy = false;
  let lastScannedShips = null;
  let lastScanMeta = null;
  let targetSite = resolveTargetSite('');

  if (versionEl) {
    versionEl.textContent = `v${getExtensionVersion()}`;
  }

  function setStatus(message, tone = 'info') {
    statusEl.textContent = message;
    statusEl.classList.remove('status-warn', 'status-error', 'status-ok');
    if (tone === 'warn') statusEl.classList.add('status-warn');
    else if (tone === 'error') statusEl.classList.add('status-error');
    else if (tone === 'ok') statusEl.classList.add('status-ok');
  }

  function syncControlStates() {
    btnSyncWeb.disabled = isBusy || !isOnHangar;
    btnSyncWeb.classList.toggle('is-busy', isBusy);
    btnCsv.disabled = isBusy || !isOnHangar;
    btnCsv.classList.toggle('is-busy', isBusy);
    btnJson.disabled = isBusy || !isOnHangar;
    btnJson.classList.toggle('is-busy', isBusy);
    if (btnRetryGlass) {
      btnRetryGlass.disabled = isBusy;
      btnRetryGlass.classList.toggle('is-busy', isBusy);
    }
    if (exportHintEl) {
      exportHintEl.classList.toggle('hidden', isOnHangar);
    }
  }

  function updateGlassIndicator(connected, offlineLabel = 'Web Only') {
    glassConnected = Boolean(connected);
    if (glassPill && glassPillText) {
      glassPill.classList.toggle('connected', glassConnected);
      glassPillText.textContent = glassConnected ? 'Glass Connected' : offlineLabel;
    }
    updateSyncButtonLabel();
  }

  function updateSyncButtonLabel() {
    btnSyncWeb.textContent = glassConnected
      ? `Sync to ${targetSite.host} + Glass`
      : `Sync to ${targetSite.host}`;
  }

  function renderDeltaSummary(metricsText, detailText = '') {
    if (!deltaCard || !deltaMetrics || !metricsText) return;
    deltaMetrics.textContent = metricsText;
    if (deltaDetail) {
      deltaDetail.textContent = detailText || '';
      deltaDetail.classList.toggle('hidden', !detailText);
    }
    deltaCard.classList.remove('hidden');
  }

  function recordScanAndRenderDelta(ships) {
    let prevNames = null;
    try {
      const rawPrev = localStorage.getItem(LAST_SCAN_KEY);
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
    renderDeltaSummary(delta.metricsText, delta.detailText);

    try {
      localStorage.setItem(LAST_SCAN_KEY, JSON.stringify(ships.map((s) => s.name)));
      localStorage.setItem(
        LAST_SUMMARY_KEY,
        JSON.stringify({
          metricsText: delta.metricsText,
          detailText: delta.detailText,
          scannedAt: new Date().toISOString(),
        })
      );
    } catch {}

    return delta;
  }

  function setBusy(busy) {
    isBusy = Boolean(busy);
    syncControlStates();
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
    updateGlassIndicator(connected);
    return glassConnected;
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

  async function checkTabState() {
    try {
      const tab = await getActiveTab();
      isOnHangar = isRsiHangarUrl(tab?.url);
      btnOpenRsi.classList.toggle('hidden', isOnHangar);
      btnSyncWeb.classList.toggle('hidden', !isOnHangar);
      syncControlStates();
      setStatus(
        isOnHangar
          ? 'RSI My Hangar detected — click Sync above.'
          : 'Step 1: Open your RSI My Hangar page, then click this icon again to sync.',
        'info'
      );
    } catch {
      isOnHangar = false;
      syncControlStates();
      setStatus('Open robertsspaceindustries.com/account/pledges first.', 'info');
    }
  }

  async function scanActiveHangarTab() {
    const tab = await getActiveTab();
    if (!tab?.id || !isRsiHangarUrl(tab.url)) {
      throw new Error('Please open https://robertsspaceindustries.com/account/pledges first.');
    }

    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: injectedHangarScanner,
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

  function csvEscape(val) {
    return `"${String(val || '').replace(/"/g, '""')}"`;
  }

  btnOpenRsi.addEventListener('click', () => {
    chrome.tabs.create({ url: RSI_HANGAR_URL });
  });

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
      updateSyncButtonLabel();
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
      updateSyncButtonLabel();
      setStatus('Reset destination to certifleet.org.', 'ok');
    });
  }

  if (btnRetryGlass) {
    btnRetryGlass.addEventListener('click', async () => {
      if (!Array.isArray(lastScannedShips) || lastScannedShips.length === 0) {
        btnRetryGlass.classList.add('hidden');
        setStatus('Click Sync above to scan your RSI Hangar first.', 'info');
        return;
      }
      setBusy(true);
      setStatus('Retrying local Glass sync…', 'info');
      try {
        const pushed = await pushToLocalGlass(lastScannedShips);
        if (pushed) {
          updateGlassIndicator(true);
          btnRetryGlass.classList.add('hidden');
          const truncNote = lastScanMeta?.truncated
            ? ' Note: 50-page scan cap was reached; some pledges may be omitted.'
            : '';
          setStatus(
            `Synced ${lastScannedShips.length} ships to local Glass!${truncNote}`,
            lastScanMeta?.truncated ? 'warn' : 'ok'
          );
        } else {
          updateGlassIndicator(false, 'Glass Offline');
          btnRetryGlass.classList.remove('hidden');
          setStatus(
            'Local Glass still did not respond on 127.0.0.1:47110. Make sure Glass is running and click Retry Glass Sync.',
            'warn'
          );
        }
      } finally {
        setBusy(false);
      }
    });
  }

  btnSyncWeb.addEventListener('click', async () => {
    setBusy(true);
    if (btnRetryGlass) btnRetryGlass.classList.add('hidden');
    setStatus('Scanning RSI Hangar pages…', 'info');
    try {
      const scanResult = await scanActiveHangarTab();
      const { ships, pagesScanned, truncated } = scanResult;
      if (ships.length === 0) {
        const emptyInfo = describeEmptyScan(scanResult);
        setStatus(emptyInfo.message, emptyInfo.tone);
        return;
      }

      lastScannedShips = ships;
      lastScanMeta = { pagesScanned, truncated: Boolean(truncated) };
      recordScanAndRenderDelta(ships);

      const b64 = btoa(unescape(encodeURIComponent(JSON.stringify(ships))));
      const hashPayload = `#import=${encodeURIComponent(b64)}`;

      const attemptedGlass = glassConnected;
      const pushedGlass = attemptedGlass ? await pushToLocalGlass(ships) : false;
      const glassFailed = attemptedGlass && !pushedGlass;
      const pageLabel = `${pagesScanned} ${pagesScanned === 1 ? 'page' : 'pages'}`;
      const truncSuffix = truncated
        ? ' Warning: 50-page scan limit reached — some pledges may not be included.'
        : '';

      if (glassFailed) {
        updateGlassIndicator(false, 'Glass Offline');
        if (btnRetryGlass) btnRetryGlass.classList.remove('hidden');
        setStatus(
          `Synced ${ships.length} ships (${pageLabel}) to ${targetSite.host} (opened in background tab), but local Glass failed to respond. Start Glass and click "Retry Glass Sync".${truncSuffix}`,
          'warn'
        );
        await chrome.tabs.create({ url: `${targetSite.url}${hashPayload}`, active: false });
      } else if (truncated) {
        setStatus(
          pushedGlass
            ? `Synced ${ships.length} ships (${pageLabel}) to ${targetSite.host} + Glass (opened in background tab).${truncSuffix}`
            : `Synced ${ships.length} ships (${pageLabel}) to ${targetSite.host} (opened in background tab).${truncSuffix}`,
          'warn'
        );
        await chrome.tabs.create({ url: `${targetSite.url}${hashPayload}`, active: false });
      } else {
        setStatus(
          pushedGlass
            ? `Synced ${ships.length} ships (${pageLabel}) to ${targetSite.host} + Glass!`
            : `Synced ${ships.length} ships (${pageLabel}) to ${targetSite.host}!`,
          'ok'
        );
        await chrome.tabs.create({ url: `${targetSite.url}${hashPayload}`, active: true });
      }
    } catch (err) {
      setStatus(err.message || 'Scan failed.', 'error');
    } finally {
      setBusy(false);
    }
  });

  btnCsv.addEventListener('click', async () => {
    setBusy(true);
    setStatus('Scanning RSI Hangar pages…', 'info');
    try {
      const scanResult = await scanActiveHangarTab();
      const { ships, truncated } = scanResult;
      if (ships.length === 0) {
        const emptyInfo = describeEmptyScan(scanResult);
        setStatus(emptyInfo.message, emptyInfo.tone);
        return;
      }
      recordScanAndRenderDelta(ships);
      const csv = [
        'ship,custom_name,insurance',
        ...ships.map((s) => [csvEscape(s.name), csvEscape(s.customName), csvEscape(s.insurance)].join(',')),
      ].join('\n');
      const filename = `${targetSite.filePrefix}.csv`;
      downloadFile(filename, csv, 'text/csv;charset=utf-8');
      if (truncated) {
        setStatus(
          `Exported ${ships.length} ships to ${filename}. Warning: 50-page scan limit reached — some pledges may not be included.`,
          'warn'
        );
      } else {
        setStatus(`Exported ${ships.length} ships to ${filename}`, 'ok');
      }
    } catch (err) {
      setStatus(err.message || 'Export failed.', 'error');
    } finally {
      setBusy(false);
    }
  });

  btnJson.addEventListener('click', async () => {
    setBusy(true);
    setStatus('Scanning RSI Hangar pages…', 'info');
    try {
      const scanResult = await scanActiveHangarTab();
      const { ships, truncated } = scanResult;
      if (ships.length === 0) {
        const emptyInfo = describeEmptyScan(scanResult);
        setStatus(emptyInfo.message, emptyInfo.tone);
        return;
      }
      recordScanAndRenderDelta(ships);
      const filename = `${targetSite.filePrefix}.json`;
      downloadFile(
        filename,
        JSON.stringify(
          {
            exportedAt: new Date().toISOString(),
            source: 'certifleet-hangar-sync',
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
        setStatus(`Exported ${ships.length} ships to ${filename}`, 'ok');
      }
    } catch (err) {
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
      Array.from(document.querySelectorAll('button, summary, input[type="url"]')).filter((el) => {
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
        } else if (active.tagName === 'BUTTON' || active.tagName === 'SUMMARY') {
          active.click();
        } else if (active.tagName === 'INPUT') {
          active.focus();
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

  try {
    const savedCustomUrl = localStorage.getItem(CUSTOM_URL_KEY) || '';
    if (savedCustomUrl && customUrlInput) {
      customUrlInput.value = savedCustomUrl;
    }
    targetSite = resolveTargetSite(savedCustomUrl);
    const lastSummaryRaw = localStorage.getItem(LAST_SUMMARY_KEY);
    if (lastSummaryRaw) {
      const lastSummary = JSON.parse(lastSummaryRaw);
      if (lastSummary?.metricsText) {
        renderDeltaSummary(lastSummary.metricsText, lastSummary.detailText || '');
      }
    }
  } catch {}

  updateSyncButtonLabel();
  syncControlStates();
  probeLocalGlass();
  checkTabState();
  initGamepadNavigation();
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    injectedHangarScanner,
    computeHangarDelta,
    normalizeShipKey,
    resolveTargetSite,
    validateCustomUrl,
    getExtensionVersion,
  };
}
