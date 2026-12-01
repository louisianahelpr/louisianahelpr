/**
 * Sales and discount-code copy for the gift guides, cleaned from the raw feed words (holiday audit 1121 #57: lines
 * cut off mid-sentence ("... Plus Free Charm with"), rows that are not sales ("The Gazelle Rhinestone Revival brings
 * eye-catching sparkle ..."), ALL CAPS ("BLACK FRIDAY SALE:"), "Shop Now!", an end date inside the text beside the
 * row's own "Ends Nov 30", "Lancome" for Lancôme, and codes that said only "Holiday code").
 *
 * ONE rule, used twice: scripts/gift-guide-picks.mjs cleans SALES and DEAL_CODES before it writes them, and the
 * sidebar and the deals days (GiftGuidesSidebar, GiftGuideDeals) clean what they read, so a file written before this
 * rule (or a later feed row) never shows raw. Cleaning is idempotent. Plain ESM (the generator imports it).
 * Guard: src/test/giftGuideHolidayPolish1121c.test.ts.
 */

/** Feed words rewritten by hand where the generic rules cannot recover the offer (each checked against its feed row). */
export const OFFER_REWRITES = {
  // The Home Depot: the feed's "- 4K Select" is the Fire TV Stick model, not the word "select".
  "Over 60% off Fire TV Stick - 4K Select": "Over 60% off Fire TV Stick 4K Select",
  // _later-deals.json Fabrique: the feed cut "Free Charm with" off before its spend (a price, so the loader drops it).
  "Black Friday Warm-up - Up to 50% off Orders and Free Shipping Plus Free Charm with": "Black Friday warm-up: up to 50% off and free shipping",
  // Ulta: "Purchase of" lost its dollar amount the same way.
  "Get a Free Magic Pick Nail Art Stickers, Under The Tree with a Dashing Diva Purchase of": "Free Magic Pick nail art stickers with a $15 Dashing Diva purchase",
  // At Home: the feed's Mavely link (mavely.app.link/jDJMNKoQa8b) opens the 12ft Pre-Lit Jackson Pine Tree, $649.99 on
  // athome.com 2026-11-22 with no 50% off shown, under the site's "Up to 50% off Black Friday deals" banner; the 7ft Slim
  // tree the feed names is not what the link opens (links audit 1122 night #13).
  "Save 50% on the 7ft Slim Jackson Pine Tree": "Up to 50% off Black Friday deals; this link opens the 12ft Pre-Lit Jackson Pine Tree",
  // Holiday Deals (owner pop-up 11-30, "Rename to Holiday Deals"): no Cyber Monday wording on a card from Dec 1.
  "Up to 30% off 400+ Deals During Cyber Monday": "Up to 30% off 400+ deals",
  // Holiday Deals verify 12-01 (brand sites read 2026-12-01): the store's own words.
  // Kids Foot Locker: the site says "25% off Nike Tech Fleece"; "21%" appears nowhere.
  "21% off Tech Fleece": "25% off Nike Tech Fleece",
  // Neiman Marcus: its banner and sale page say "THE DESIGNER SALE / UP TO 60% OFF".
  "Designer Sale: Save up to 50% off select Merchandise": "Designer sale: up to 60% off",
  // No Black Friday / Cyber Monday wording on a card from Dec 1.
  "Black Friday/Cyber Monday: Up to 60% off Select items and Get Free Shipping on Orders": "Up to 60% off select items",
  "Black Friday Cyber Monday 2026: 30% off Sitewide": "30% off everything",
  "Save 20% off Breville ovens. Ends 12/1.": "20% off Breville ovens",
  "Flo's Holiday Dollar Deals -- Save on Crafts, Decor, and Holiday Supplies": "Flo's Holiday Dollar Deals: save on crafts, decor and holiday supplies",
};

/**
 * A feed sale's end day corrected by hand, by its link (the feed's own day is wrong). Ring Concierge: the store and its
 * ShopMy chat say the 30% off ends Dec 1 (ringconcierge.com 2026-11-30, "30% Off Everything Ends Tomorrow"; its deal
 * card says Dec 1), but the Later feed row says Dec 2 (pins-1130c, ~/.lh-shots/cm-check-1130.md): one date everywhere.
 */
export const SALE_ENDS = {
  "https://mavely.app.link/KnQZI4HQa8b": "2026-12-01",
  "https://mavely.app.link/ZQy0exBQa8b": "2026-11-30", // Kevin Murphy: 20% sitewide gone from the US store 2026-12-01
  "https://mavely.app.link/pJdgYYGQa8b": "2026-11-30", // Ulta: the sale ended 2 AM CT Dec 1
  "https://mavely.app.link/nQCx8LQQa8b": "2026-12-12", // Ulta: "valid thru 12.12.26"
  "https://mavely.app.link/UnUPL0KQa8b": "2026-12-26", // Ulta Dashing Diva: "valid thru 12.26.26"
};

/**
 * The real offer of a code whose feed words carried a product price (the loader then wrote "Holiday code"), from the
 * same feed row (_later-deals.json), with the product price left out.
 */
export const CODE_OFFERS = {
  // "K-Cup Pods $13.99 Per Box (20-24 ct)" with code WINTERBREW.
  WINTERBREW: "K-Cup pods on sale",
  // "Squishy Advent Calendars are $6.99+, extra $5 off $20 with code SQUISH".
  SQUISH: "Extra $5 off $20 on squishy advent calendars",
  // "Buy More, Earn More! Earn a $50-$1,250 Gift Card with code NMTREAT".
  NMTREAT: "A gift card back when you buy more",
};

/**
 * Each feed code's own affiliate link (its _later-deals.json row's affiliate_href), so the codes box opens the store
 * after a copy (holiday audit 1121 #81). An owner's code (giftGuides.ts discountCodes) carries its `href` inline.
 */
export const CODE_LINKS = {
  WINTERBREW: "https://mavely.app.link/qtj9YjqQa8b",
  SQUISH: "https://mavely.app.link/xfxJPdKQa8b",
  NMTREAT: "https://mavely.app.link/451RGK7Qa8b",
  GRATITUDE: "https://mavely.app.link/1IAq8TqQa8b",
};

/** Store names as the brands spell them. */
export const STORE_SPELLING = { Lancome: "Lancôme", "Kitchen Aid": "KitchenAid" };

/** Words that stay in capitals (acronyms and brand marks). */
const KEEP_CAPS = new Set(["BFCM", "VS", "PINK", "NYX", "NB", "HG", "TV", "PJS", "CB2", "UGG", "USA", "LSU", "BOGO"]);
/** A line that ends on one of these was cut off by the feed. */
const DANGLING = /\b(with|of|our|and|the|a|an|for|to|your)$/i;
/** What makes a line a sale: a percent, a dollar amount off, something free, a gift with purchase, buy-get, or the
 * words sale/deal/save/off. */
const IS_OFFER = /\d\s?%|\$\s?\d|\bfree\b|\bgift with\b|\bbogo\b|\bbuy\b.*\bget\b|\bsale\b|\bdeals?\b|\bsave\b|\boff\b/i;

const isCapsWord = (w) => {
  const bare = w.replace(/[^A-Za-z0-9]/g, "");
  return bare.length >= 2 && /[A-Z]/.test(bare) && bare === bare.toUpperCase() && !/\d/.test(bare) && !KEEP_CAPS.has(bare);
};
/** A run of two or more words in capitals is shouting ("BLACK FRIDAY SALE:"); one word alone is a brand (HEYDUDE, DKNY). */
const unshout = (s) => {
  const parts = s.split(/(\s+)/);
  const words = parts.map((p, i) => (i % 2 === 0 ? p : null));
  for (let i = 0; i < words.length; i += 2) {
    let j = i;
    while (j < words.length && words[j] !== null && isCapsWord(words[j])) j += 2;
    if ((j - i) / 2 >= 2) for (let k = i; k < j; k += 2) parts[k] = parts[k].toLowerCase();
    if (j > i) i = j - 2;
  }
  return parts.join("").replace(/\bblack friday\b/gi, "Black Friday").replace(/\bcyber monday\b/gi, "Cyber Monday");
};

/**
 * Feed words that come in Title Case ("Up to 30% off 400+ Deals During Cyber Monday") and read as normal words in a
 * sentence (guides audit 1122 #15). Only these go to lower case, so brands and products ("Fire TV Stick", "Nyx") keep
 * their capitals; "Black Friday" and "Cyber Monday" are protected.
 */
const COMMON_WORDS = new Set((
  "up to on off of the and in a an with for from your our any all select sale sales deals deal event early access orders order " +
  "purchase sitewide items item styles style sets set furniture markdowns outerwear sweaters tops sleep jewelry bedding decor " +
  "tabletop free shipping extra over take save get buy one enjoy exclusive savings countertop appliances accessories " +
  "collection tools hot cosmetics styling best sellers best-sellers designer clearance fashion favorites home new arrivals " +
  "everyday season beauty biggest big hair energy week long warm-up holiday supplies crafts dollar during during massage " +
  "are is chairs chair play candy food fine gift gifts day days mix match pre final last year warm winter fragrance sets"
).split(/\s+/));
const PROTECTED = /\b(Black Friday|Cyber Monday|Cyber Week|Small Business Saturday)\b/g;

/** Title Case feed words to sentence case: common words lower, the first word and anything not listed unchanged. */
export function sentenceCase(s) {
  const keep = [];
  const guarded = s.replace(PROTECTED, (m) => { keep.push(m); return `\u0000${keep.length - 1}\u0000`; });
  const out = guarded.replace(/(^|[^\w'\u0000-])([A-Z][a-z'-]*)(?=$|[^\w'-])/g, (m, pre, w, off) => {
    const first = (off === 0 && pre === "") || /:\s$/.test(guarded.slice(0, off + pre.length));
    return !first && COMMON_WORDS.has(w.toLowerCase()) ? pre + w.toLowerCase() : m;
  }).replace(/\u0000(\d+)\u0000/g, (_, i) => keep[Number(i)]);
  return out;
}

/** The cleaned line, or null when it is no sale or was cut off past saving. */
export function cleanOffer(raw) {
  let s = String(raw ?? "").trim();
  if (!s) return null;
  if (OFFER_REWRITES[s]) return OFFER_REWRITES[s];
  s = s
    .replace(/\s*\bShop Now\b!?/gi, "")
    .replace(/\s*-\s*Happy Shopping\b!?/i, "")
    .replace(/\s*\bEnds\s+\d{1,2}\/\d{1,2}(\/\d{2,4})?\.?/gi, "")
    .replace(/\bOFF\*/g, "off")
    .replace(/\s+--\s+/g, " - ")
    .replace(/\bLancome\b/g, "Lancôme");
  s = unshout(s);
  s = s.replace(/\s+/g, " ").replace(/[\s.!]+$/, "").trim();
  if (!s) return null;
  // A first letter lowered by the capitals rule goes back up ("BLACK FRIDAY SALE: ..." -> "Black Friday sale: ...").
  s = s[0].toUpperCase() + s.slice(1);
  s = sentenceCase(s);
  if (DANGLING.test(s)) return null;
  if (!IS_OFFER.test(s)) return null;
  return s;
}

/** A store's name as the brand spells it. */
export const cleanStore = (store) => STORE_SPELLING[store] ?? store;

/** The sales list with each line cleaned, and the lines that are no sale left out. */
export function cleanSales(sales) {
  return sales.flatMap((x) => {
    const offer = cleanOffer(x.offer);
    const ends = Object.prototype.hasOwnProperty.call(SALE_ENDS, x.href) ? { ends: SALE_ENDS[x.href] } : {};
    return offer ? [{ ...x, store: cleanStore(x.store), offer, ...ends }] : [];
  });
}

/**
 * Feed codes the store no longer takes (cm-check-1130, keurig.com 2026-11-30: WINTERBREW is gone; its live code
 * MERRY33 is in src/content/giftGuideCodes.json). Left out wherever the codes are read, until the feed drops them too.
 */
export const RETIRED_CODES = new Set(["WINTERBREW"]);

/** The codes with each offer cleaned; a "Holiday code" takes its real offer, and a code with none is left out. */
export function cleanCodes(codes) {
  return codes.flatMap((c) => {
    if (RETIRED_CODES.has(c.code)) return [];
    const offer = CODE_OFFERS[c.code] ?? (c.offer === "Holiday code" ? null : cleanOffer(c.offer));
    const href = c.href ?? CODE_LINKS[c.code];
    return offer ? [{ ...c, store: cleanStore(c.store), offer, ...(href ? { href } : {}) }] : [];
  });
}

/**
 * A code or sale line as its card shows it on a deals day page (polish audit 1127 #18: the page title already names the
 * day, so "(Black Friday)" and a leading "Black Friday through Cyber Monday:" repeated it on card after card). Only the
 * words shown change: which day a line belongs to is still read from its full offer (namesOtherDay). A line that is
 * nothing but the day's name stays as it is.
 */
const DAY_PAREN = /\s*\((?:early\s+)?(?:black friday|cyber monday|cyber week|bfcm)[^)]*\)/gi;
const DAY_LEAD = /^(?:the\s+)?(?:early\s+)?(?:black friday|cyber monday|cyber week(?:end)?|cyber sale|bfcm)\b[^:]{0,40}:\s*/i;
export function offerOnly(offer) {
  const raw = String(offer ?? "");
  const t = raw.replace(DAY_PAREN, "").replace(DAY_LEAD, "").replace(/\s+/g, " ").trim();
  if (!t || t === raw) return raw;
  return t[0].toUpperCase() + t.slice(1);
}
