/**
 * Reads every page of My Hangar from inside the RSI tab.
 *
 * chrome.scripting.executeScript sends this function to the tab as source text, so it can't use
 * anything outside its own body: no imports and no shared helpers.
 *
 * Only `complete` carries ships. A sync replaces the whole fleet at its destination, so a scan that
 * stops partway must never be mistaken for a smaller hangar.
 *
 * @param {{ shipsOnly?: boolean, retryDelayMs?: number }} [options]
 * @returns {Promise<
 *   | { status: 'complete', ships: object[], pagesScanned: number, totalBlocks: number, truncated: boolean }
 *   | { status: 'signed-out' }
 *   | { status: 'interrupted', page: number }
 * >}
 */
export async function injectedHangarScanner(options) {
  const MAX_PAGES = 50;
  const MAX_ATTEMPTS = 3;
  const PAGE_TIMEOUT_MS = 20_000;
  const shipsOnly = options?.shipsOnly !== false;
  const retryDelayMs = options?.retryDelayMs ?? 1000;

  const insuranceRank = (code) => {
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
    const text = String(raw || '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!text) return null;
    let best = null;
    const consider = (badge) => {
      if (badge && insuranceRank(badge) > insuranceRank(best)) {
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
        '',
      )
      .trim()
      .replace(/^["'“”‘’]+|["'“”‘’]+$/g, '')
      .trim();
    if (cleaned.length < 2 || cleaned.length > 64) return '';
    if (
      /^(?:none|n\/a|null|undefined|rename|edit|change\s+name|name\s+your\s+ship|name\s+reservation|-)$/i.test(
        cleaned,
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

    for (const el of root.querySelectorAll(
      '.custom-name-text, .js-custom-name, [data-custom-name]',
    )) {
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
          /^(?:custom\s+(?:ship|vessel)\s+name|vessel\s+name|christened\s+name|name)\s*:\s*(.+)$/i,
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
    let s = String(raw || '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!s) return '';
    if (isFallbackHeader) {
      s = s
        .replace(
          /^(?:standalone\s+ships?|game\s+packages?|packages?|starter\s+packs?|combo)\s*[-–:]\s*/i,
          '',
        )
        .replace(
          /\s*[-–]\s*(?:warbond|lti|lifetime\s+insurance|\d+\s*[-\s]?(?:month|year)s?\s+insurance|iae\s*\d*|ilw\s*\d*|invictus(?:\s+launch\s+week)?\s*\d*)+\s*$/gi,
          '',
        )
        .replace(/\s+starter\s+pack$/i, '')
        .trim();
    }
    return s;
  };

  const normalizeKey = (str) => {
    const base = String(str || '')
      .toLowerCase()
      .replace(
        /^(?:standalone\s+ships?|game\s+packages?|packages?|starter\s+packs?|combo)\s*[-–:]\s*/i,
        '',
      )
      .replace(/\b(?:warbond|lti|lifetime\s+insurance)\b/gi, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
    const strippedMfg = base
      .replace(
        /^(?:aegis|anvil|aopoa|argo|banu|consolidated\s+outland|crusader|drake|esperia|gatac|greycat|kruger|mirai|misc|musashi|origin|roberts\s+space\s+industries|rsi|tumbril|vanduul|xian)\s+/i,
        '',
      )
      .trim();
    return strippedMfg.length >= 2 ? strippedMfg : base;
  };

  const extractFromDoc = (doc, blocksBefore) => {
    let candidates = Array.from(doc.querySelectorAll('.list-items > li'));
    if (candidates.length === 0) {
      candidates = Array.from(
        doc.querySelectorAll('.pledge, .pledge-row, .pledge-item, [data-pledge-id]'),
      );
    }
    if (candidates.length === 0) {
      candidates = Array.from(doc.querySelectorAll('.row')).filter((el) =>
        el.querySelector('.pledge-name, .js-pledge-name, h3.title, .title-col h3, .items .item'),
      );
    }

    const topBlocks = candidates.filter(
      (el) => !candidates.some((other) => other !== el && other.contains(el)),
    );

    const realBlocks = topBlocks.filter((el) => {
      if (el.matches && el.matches('.empty, .empy-list, .empty-list, .no-results')) return false;
      const txt = String(el.textContent || '').trim();
      if (!txt || /^(?:you have no pledges|no pledges found)/i.test(txt)) return false;
      return Boolean(
        el.querySelector(
          'h3, .pledge-name, .js-pledge-name, .title-col, .wrapper-col, .items .item, .item .title, [data-pledge-id]',
        ),
      );
    });

    const extracted = [];
    const sigParts = [];

    for (const block of realBlocks) {
      const idInput = block.querySelector('input.js-pledge-id, [data-pledge-id]');
      const pledgeId =
        (idInput &&
          (idInput.getAttribute('value') ||
            idInput.value ||
            idInput.getAttribute('data-pledge-id'))) ||
        '';

      let pledgeTitle = '';
      const nameInput = block.querySelector('input.js-pledge-name');
      if (nameInput) {
        pledgeTitle = String(nameInput.getAttribute('value') || nameInput.value || '').trim();
      }
      if (!pledgeTitle) {
        const headerEl = block.querySelector(
          '.title-col h3, h3.js-pledge-name, .pledge-name, h3.title, h3',
        );
        if (headerEl)
          pledgeTitle = String(headerEl.textContent || '')
            .replace(/\s+/g, ' ')
            .trim();
      }

      sigParts.push(`${pledgeId}:${pledgeTitle}`);

      // 1. Collect highest insurance badge in this pledge block
      let pledgeInsurance = null;
      const considerIns = (text) => {
        const badge = parseInsurance(text);
        if (badge && insuranceRank(badge) > insuranceRank(pledgeInsurance)) {
          pledgeInsurance = badge;
        }
      };

      const rawItemEls = Array.from(
        block.querySelectorAll(
          '.items .item, .with-images .item, .without-images .item, .also-contains .item, .alsocontains .item, .pledge-items .item, .item',
        ),
      );
      const itemEls = rawItemEls.filter(
        (el) => !rawItemEls.some((other) => other !== el && other.contains(el)),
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
      for (const extraEl of block.querySelectorAll(
        '.also-contains, .alsocontains, .without-images, .more',
      )) {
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
        const rawTitle = String(titleEl ? titleEl.textContent : '')
          .replace(/\s+/g, ' ')
          .trim();
        if (!rawTitle || rawTitle.length < 2) continue;

        const kindEl = itemEl.querySelector('.kind');
        const kind = String(kindEl ? kindEl.textContent : '')
          .replace(/\s+/g, ' ')
          .trim();
        const isShipKind = /\b(?:ship|vehicle|spacecraft|snub|gravlev|hover)\b/i.test(kind);

        if (kind) {
          if (/insurance/i.test(kind)) continue;
          if (
            /\b(?:hangar|game|digital|manual|soundtrack|map|credits|uec|reservation)\b/i.test(kind)
          ) {
            continue;
          }
          if (shipsOnly) {
            if (
              /\b(?:upgrade|weapon|component|decoration|skin|paint|livery|equipment|armor|armour|clothing|apparel|flair|poster|trophy|subscriber|merchandise|ticket)\b/i.test(
                kind,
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
      if (
        blockShips.length === 0 &&
        pledgeTitle &&
        !sawExplicitNonShipItem &&
        !isNonShipTitle(pledgeTitle)
      ) {
        const isGenericMultiPack =
          itemEls.length > 0 &&
          /\b(?:pack|bundle|collection|convoy|armada|fleet)\b/i.test(pledgeTitle) &&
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
          ship.instanceId = `rsi-blk:${blocksBefore + sigParts.length}:${sIdx}:${normalizeKey(ship.name)}`;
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
        if (insuranceRank(item.insurance) > insuranceRank(prev.insurance)) {
          prev.insurance = item.insurance;
        }
      }
    }
  };

  const detectAuthRequired = (doc, pageUrl = '') => {
    if (
      /(?:\/|^)(?:signin|sign-in|login|log-in|auth|connect)(?:[/?#]|$)/i.test(String(pageUrl || ''))
    ) {
      return true;
    }
    if (!doc) return false;
    const hasEmptyHangarNotice = Boolean(
      doc.querySelector('.list-items .empty, .empy-list, .empty-list, .no-results'),
    );
    const hasSignOutLink = Boolean(
      doc.querySelector('a[href*="signout" i], a[href*="logout" i], .js-signout, .sign-out'),
    );
    const bodyText = String(doc.body?.textContent || '')
      .replace(/\s+/g, ' ')
      .trim();
    if (
      hasEmptyHangarNotice ||
      /\b(?:you have no pledges|no pledges found|your hangar is empty)\b/i.test(bodyText)
    ) {
      return false;
    }
    const hasLoginForm = Boolean(
      doc.querySelector(
        'input[type="password"], form[action*="signin" i], form[action*="login" i], form[action*="auth" i], .js-signin-form, .signin-form, #signin-form',
      ),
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
        bodyText,
      )
    ) {
      return true;
    }
    return false;
  };

  const emitProgress = (page) => {
    // The popup may have been closed; the scan has nobody left to report to.
    chrome.runtime
      .sendMessage({ type: 'hangar-scan-progress', page, shipsFound: mergedByKey.size })
      .catch(() => {});
  };

  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  const fetchPage = async (page) => {
    const url = `${window.location.pathname.replace(/\/$/, '')}?page=${page}`;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      if (attempt > 1) await wait(retryDelayMs * 2 ** (attempt - 2));
      try {
        const resp = await fetch(url, {
          credentials: 'include',
          signal: AbortSignal.timeout(PAGE_TIMEOUT_MS),
        });
        if (resp.status === 401 || resp.status === 403) return { status: 'signed-out' };
        if (resp.status === 404 && page > 1) return { status: 'past-end' };
        if (resp.ok) {
          if (detectAuthRequired(null, resp.url)) return { status: 'signed-out' };
          const doc = new DOMParser().parseFromString(await resp.text(), 'text/html');
          return { status: 'loaded', doc };
        }
        const isTemporary = resp.status === 429 || resp.status >= 500;
        if (!isTemporary) break;
      } catch {
        // A dropped connection or timeout is worth another attempt.
      }
    }
    return { status: 'interrupted', page };
  };

  const isOnFirstPage = !window.location.search || /[?&]page=1(&|$)/.test(window.location.search);
  // If even the open page looks signed out, that look says nothing about the later pages.
  const openPageLooksSignedOut = detectAuthRequired(document, window.location.href);

  const seenSignatures = new Set();
  let totalBlocks = 0;
  let pagesScanned = 0;

  for (let page = 1; page <= MAX_PAGES; page++) {
    const loaded =
      page === 1 && isOnFirstPage ? { status: 'loaded', doc: document } : await fetchPage(page);
    if (loaded.status === 'past-end') break;
    if (loaded.status !== 'loaded') return loaded;

    const { entries, rawBlockCount, pageSignature } = extractFromDoc(loaded.doc, totalBlocks);
    if (rawBlockCount === 0 && entries.length === 0) {
      const looksSignedOut =
        loaded.doc === document ? openPageLooksSignedOut : detectAuthRequired(loaded.doc);
      if (looksSignedOut && (page === 1 || !openPageLooksSignedOut)) {
        return { status: 'signed-out' };
      }
      break;
    }
    // RSI may answer a page past the end by repeating an earlier one.
    if (pageSignature && seenSignatures.has(pageSignature)) break;

    seenSignatures.add(pageSignature);
    totalBlocks += rawBlockCount;
    mergeEntries(entries);
    pagesScanned = page;
    emitProgress(page);
  }

  return {
    status: 'complete',
    ships: Array.from(mergedByKey.values()),
    pagesScanned: Math.max(1, pagesScanned),
    totalBlocks,
    truncated: pagesScanned === MAX_PAGES,
  };
}
