/**
 * Questions shoppers ask, answered from each page's own data (owner pop-up 2026-11-22 9:40 PM: "Q&A + updated date +
 * byline", so AI assistants and search engines that read the page can quote it). One short Q&A per page near its end,
 * on Her, Him, Kids, the 25 Days sponsors page, the three deals days and the Holiday Hub, with an "Updated" day (the
 * day the page's data last changed, src/content/guideUpdated.json, scripts/guide-updated.mjs) and a one-line byline.
 *
 * Every answer names real rows from the page (picks with the price the card shows, deals still on, sponsors, lights
 * and events not over), so it can never say something the page does not. Plain words: no hype, no "y'all", no
 * affiliate wording, nothing addressed to an AI. Prices are the card's ("~$24", "from $41"), and only where the card
 * shows one today (pickPriceShown.mjs).
 *
 * Plain dependency-light ESM: api/share.ts (the pre-JS body and its FAQPage JSON-LD) and the page's lazy GuideQa
 * section both call it, so the raw HTML and the page say the same thing. Never imported by the guide route's first
 * chunk (the /gift-guides/:slug budget). Types: guideQa.d.mts. Guard: src/test/guideAiSearch1122.test.tsx.
 */

import { checkedDays, pickPriceCurrent, pickPriceShown, priceDay, priceSectionId, shownDollars } from "./pickPriceShown.mjs";
import { TWENTY_FIVE_DAYS } from "./seoBodies.mjs";
import { DEAL_EVENTS, RETITLE_AFTER, dealEnds, dealsIn, isSteal, liveDeals } from "../content/giftGuideDeals.mjs";
import { filterEvents, filterLights } from "../content/holidayHub/holidayHub.mjs";
import { THEME_GUIDE_NAMES_1124 } from "../content/giftGuideLive.mjs";
import { guideSeasonOver } from "./guideSeason.mjs";
import { everydayWords } from "../content/guideSearch.mjs";
import { searchPageBySlug } from "../content/guideSearchPages.mjs";

/** The pages that carry a Q&A (each one's key in guideUpdated.json). */
export const QA_PAGES = ["her", "him", "kids", "25-days-sponsors", "black-friday", "small-business-saturday", "cyber-monday", "holidays"];

export const QA_TITLE = "Common questions";

/** Who picks, in "we" words (owner 2026-11-22 10:22 PM: "Don't say Lexi our founder, just say we"). */
export const QA_BYLINE = {
  gifts: "We picked every gift on this list.",
  other: "We put this list together.",
};

/** The catalog guides' person words. */
const WHO = { her: "her", him: "him", kids: "kids" };

/** How many rows an answer names at most (polish audit 11-27 #147: at most 3 short names, so an answer is 1-2 sentences, not a run-on list). */
export const QA_NAMED = 3;
const NAMED = QA_NAMED;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const LONG_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const ymd = (s) => (typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) ? s.split("-").map(Number) : null);

/** "Nov 22, 2026" for "2026-11-22", or "" for anything else. */
export function shortDate(day) {
  const p = ymd(day);
  return p ? `${MONTHS[p[1] - 1]} ${p[2]}, ${p[0]}` : "";
}

/** "Cadets" -> "Cadets'", "DSW" -> "DSW's" (audit 11-30 #57: the FAQ said "Cadets's"). */
export const possessive = (name) => (/s$/i.test(String(name).trim()) ? `${String(name).trim()}'` : `${String(name).trim()}'s`);
/** "Nov 22" (no year). */
const monthDay = (day) => {
  const p = ymd(day);
  return p ? `${MONTHS[p[1] - 1]} ${p[2]}` : "";
};

/** "Friday, November 27, 2026". */
const longDate = (day) => {
  const p = ymd(day);
  if (!p) return "";
  const wd = new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay();
  return `${WEEKDAYS[wd]}, ${LONG_MONTHS[p[1] - 1]} ${p[2]}, ${p[0]}`;
};

/** "Updated Nov 22, 2026", or "" when the day is missing. */
export function updatedLine(day) {
  const d = shortDate(day);
  return d ? `Updated ${d}` : "";
}

/** "A, B and C". */
function list(items) {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** The price a card shows ("~$24", "from $41", or "~$24 on Nov 24" for an older check), or "" when it shows none. */
function priceText(p, today) {
  if (!pickPriceShown(p.price, p.priceAt, today)) return "";
  const d = shownDollars(p.price);
  const on = pickPriceCurrent(p.price, p.priceAt, today) ? "" : ` on ${priceDay(p.priceAt, today, "en-US")}`;
  return `${p.priceFrom ? "from " : "~"}$${d}${on}`;
}

/**
 * V-489 (audit 12-3): an answer names a gift the way a person would, not by its full catalog title. The name stops at
 * its first ", ", " with ", " - " or " (" when at least two words come before it ("Big Chill Women's Quilted Puffer Coat
 * with Faux Fur Hood" reads "Big Chill Women's Quilted Puffer Coat").
 */
export function shortName(name) {
  const full = String(name ?? "").trim();
  const cut = full.search(/,\s|\s+with\s|\s+[-–]\s+|\s+\(|\s+\|\s+/i);
  if (cut <= 0) return full;
  const head = full.slice(0, cut).trim();
  return head.split(/\s+/).length >= 2 ? head : full;
}

const named = (p, today) => {
  const price = priceText(p, today);
  const name = shortName(p.name);
  return price ? `${name} (${price})` : name;
};

/**
 * V-510 (audit 12-3): party supplies (plates, napkins, cups) stay on the page but are not the gifts an answer leads with;
 * the answer names real gifts first.
 */
const PARTY_SUPPLY = /\b(?:plates?|napkins?|cups?|tablecloths?|table ?covers?|balloons?|party favors?|centerpieces?|cutlery)\b/i;
const giftsFirst = (xs) => [...xs.filter((p) => !PARTY_SUPPLY.test(p.name)), ...xs.filter((p) => PARTY_SUPPLY.test(p.name))];

/**
 * A catalog pick (src/content/giftGuideCatalog.ts CatalogPick) as the Q&A reads it: the page and the pre-JS data
 * (src/prerender/seoData.ts) both map through here, so both answer from the same rows.
 */
export function toQaPick(p) {
  const badges = Array.isArray(p.badges) ? p.badges : [];
  return {
    name: p.name,
    ...(typeof p.price === "number" ? { price: p.price } : {}),
    ...(p.priceAt ? { priceAt: p.priceAt } : {}),
    ...(p.priceFrom ? { priceFrom: true } : {}),
    ...(badges.includes("louisiana-made") || badges.includes("shop-louisiana") ? { la: true } : {}),
    ...(p.brand ? { brand: p.brand } : {}),
    // Where the card's link goes when it is not the business's own shop or site (guide audit 1123 #3: the sponsors Q&A
    // said every sponsor links to its own site while 47 of 109 went to Facebook, Instagram or our /25days page).
    ...(linkKind(p.href) ? { link: linkKind(p.href) } : {}),
  };
}

/** toQaPick plus its store's shown name ("Walmart"), which the themed guides' "Where can I buy" counts (owner 11-25). */
export function toStoreQaPick(p, store) {
  return { ...toQaPick(p), ...(typeof store === "string" && store ? { store } : {}) };
}

/** "social" for a Facebook or Instagram link, "ours" for a louisianahelpr.com link, "" for a shop or website. */
export function linkKind(href) {
  if (typeof href !== "string") return "";
  let host = "";
  try {
    host = new URL(href).hostname.replace(/^www\./, "");
  } catch {
    // Not a URL (a data typo): make no claim about where it goes; the links audit catches the row itself.
    return "";
  }
  if (/(^|\.)(facebook\.com|fb\.com|instagram\.com)$/.test(host)) return "social";
  if (/(^|\.)louisianahelpr\.com$/.test(host)) return "ours";
  return "";
}

/** Whether a catalog guide carries a Q&A: the QA_PAGES, and every themed kids guide (owner 11-25, search). Search pages have one too (searchPageQa). */
export const hasGuideQa = (slug) => QA_PAGES.includes(slug) || Object.prototype.hasOwnProperty.call(THEME_GUIDE_NAMES_1124, slug);

/**
 * A page's "Updated" day for its Q&A when it has no row in guideUpdated.mjs (the themed kids guides and the search pages): the newest price
 * check among its picks (as the sitemap's lastmod reads it), or undefined with none.
 */
export function newestPriceDay(picks) {
  const days = (Array.isArray(picks) ? picks : []).map((p) => p?.priceAt).filter((d) => ymd(d)).sort();
  return days.length ? days[days.length - 1] : undefined;
}

/**
 * FTU-1509 (audit 12-03): the prices answer names the oldest and the newest check day, as the list's own note does
 * ("Prices checked Nov 21–Dec 1, may change"; PickPrice.tsx PricesAsOf). It said "Prices are as of Nov 21" beside a
 * list re-priced Dec 1.
 */
function pricesCheckedAnswer(priced) {
  const days = priced.map((p) => p.priceAt).sort();
  return `Prices were checked ${checkedDays(days[0], days[days.length - 1], "en-US")}, rounded to the dollar. Prices change, so the store's page has today's price.`;
}

/** "Where can I buy ...?": where each gift's link goes, by the store its card names, the most gifts first. Empty with no store named. */
function whereToBuy(rows, what) {
  const stores = [...rows.reduce((m, p) => (p.store && !/^a /i.test(p.store) ? m.set(p.store, (m.get(p.store) ?? 0) + 1) : m), new Map())].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  if (!stores.length) return [];
  const more = stores.length - 4;
  const named4 = stores.slice(0, 4).map(([s, c]) => `${s} (${c})`);
  return [{
    q: `Where can I buy ${what}?`,
    a: `Each gift links straight to the store that sells it. The ${plural(rows.length, "gift", "gifts")} here link to ${more > 0 ? `${named4.join(", ")} and ${plural(more, "more store", "more stores")}` : list(named4)}.`,
  }];
}

/**
 * V-514 / V-518 (audit final 1221): a search page ("Gifts for her under $25") answers its own search, which of its gifts
 * are under $25 (unless the page is a price page that low already), where they are sold and how current the prices are.
 */
function searchPageQa(page, rows, priced, today) {
  if (!rows.length) return [];
  const few = (xs) => `${xs.length > NAMED ? "A few: " : ""}${list(giftsFirst(xs).slice(0, NAMED).map((p) => named(p, today)))}.`;
  const search = /^(?:Louisiana|Secret Santa)\b/.test(page.h1) ? page.h1 : page.h1[0].toLowerCase() + page.h1.slice(1);
  const qa = [{ q: `What are good ${search}?`, a: `This page has ${plural(rows.length, "gift", "gifts")}. ${few(rows)}` }];
  const under25 = page.match.under !== undefined && page.match.under <= 25 ? [] : priced.filter((p) => shownDollars(p.price) < 25);
  if (under25.length) qa.push({ q: "Which of these gifts are under $25?", a: `${under25.length === rows.length ? "All of them" : under25.length} ${under25.length === 1 ? "is" : "are"} under $25. ${few(under25)}` });
  qa.push(...whereToBuy(rows, "these gifts"));
  if (priced.length) qa.push({ q: "How current are the prices?", a: pricesCheckedAnswer(priced) });
  return qa;
}

/** A search page's build rows (src/prerender/seoData.ts seoPick: [name, store, link, { price, priceAt, priceFrom }]) as the Q&A reads them. */
export function seoRowsToQaPicks(rows) {
  return (Array.isArray(rows) ? rows : []).map(([name, where, href, x]) => toStoreQaPick({ name, href, price: x?.price, priceAt: x?.priceAt, priceFrom: x?.priceFrom }, where));
}

/**
 * A themed kids guide (owner 2026-11-25: "seen in Google searches and with other ai searches"): its price bands as
 * the page sorts them, its gifts over $50, the stores its gifts link to and how current the prices are. `theme` is its
 * name ("Monster Jam"); `rows` every pick in the page's order (toQaPick, with its store's shown name).
 */
function themeGuideQa(theme, rows, priced, today) {
  const qa = [];
  const bandOf = (id) => priced.filter((p) => priceSectionId(p.price) === id);
  const few = (xs) => `${xs.length > NAMED ? "A few: " : ""}${list(giftsFirst(xs).slice(0, NAMED).map((p) => named(p, today)))}.`;
  const small = bandOf("stocking-stuffers");
  if (small.length) qa.push({ q: `What are good ${theme} ${everydayWords("stocking stuffers")} under $10?`, a: `This guide has ${plural(small.length, everydayWords("stocking stuffer"), everydayWords("stocking stuffers"))} under $10. ${few(small)}` });
  const upTo25 = bandOf("under-25");
  if (upTo25.length) qa.push({ q: `What are good ${theme} gifts under $25?`, a: `${small.length ? everydayWords("Besides the stocking stuffers under $10, this") : "This"} guide has ${plural(upTo25.length, "gift", "gifts")} from $10 to $25. ${few(upTo25)}` });
  const upTo50 = bandOf("25-to-50");
  if (upTo50.length) qa.push({ q: `What are good ${theme} gifts under $50?`, a: `This guide has ${plural(upTo50.length, "gift", "gifts")} from $25 to $50. ${few(upTo50)}` });
  // The big gifts, the priciest first (the page lists low to high, so these sit at its end).
  const big = priced.filter((p) => shownDollars(p.price) >= 50).sort((a, b) => b.price - a.price);
  if (big.length) qa.push({ q: `What ${theme} gifts cost more than $50?`, a: `This guide has ${plural(big.length, "gift", "gifts")} at $50 or more. ${big.length > NAMED ? "The priciest: " : ""}${list(big.slice(0, NAMED).map((p) => named(p, today)))}.` });
  qa.push(...whereToBuy(rows, `these ${theme} gifts`));
  if (priced.length) {
    qa.push({ q: "How current are the prices?", a: pricesCheckedAnswer(priced) });
  }
  return qa;
}

/**
 * Her, Him, Kids, the 25 Days sponsors page and the themed kids guides. `picks`: every pick in the guide's order, each
 * { name, price?, priceAt?, priceFrom?, la?, brand?, store? } (la: the Louisiana-made or Shop Louisiana badge; store:
 * its store's shown name, which the themed guides' "Where can I buy" counts).
 */
export function catalogGuideQa(slug, picks, today) {
  const rows = (Array.isArray(picks) ? picks : []).filter((p) => p && typeof p.name === "string" && p.name);
  const priced = rows.filter((p) => pickPriceShown(p.price, p.priceAt, today));
  const qa = [];
  if (slug === "25-days-sponsors") {
    const brands = [...new Set(rows.map((p) => (p.brand ?? "").trim()).filter(Boolean))];
    if (brands.length === 0) return [];
    qa.push({
      q: `What is ${TWENTY_FIVE_DAYS.name}?`,
      // "include": a few lineup sponsors have no card here yet (guide audit 1123 #2), so the page is not the full list.
      a: `A holiday giveaway from Louisiana Helpr that ${today > TWENTY_FIVE_DAYS.endDate ? "ran" : "runs"} from ${longDate(TWENTY_FIVE_DAYS.startDate).replace(/, \d{4}$/, "")} to ${longDate(TWENTY_FIVE_DAYS.endDate)}. Its sponsors include the ${plural(brands.length, "business or brand", "businesses and brands")} on this page.`,
    });
    const more = brands.length - NAMED;
    qa.push({
      q: `Which businesses sponsor ${TWENTY_FIVE_DAYS.name}?`,
      a: `Sponsors include ${list(brands.slice(0, NAMED))}${more > 0 ? `, plus ${more} more on this page` : ""}.`,
    });
    // Under $25 = the stocking-stuffer band (under $10, owner 11-23) plus the Under $25 band.
    const under = priced.filter((p) => !p.priceFrom && ["stocking-stuffers", "under-25"].includes(priceSectionId(p.price)));
    if (under.length) qa.push({ q: "Are there sponsor gifts under $25?", a: `Yes. A few: ${list(under.slice(0, NAMED).map((p) => named(p, today)))}.` });
    // Read from the cards' own links (toQaPick link), so the answer is never wider than the page. V-550 (fix queue
    // 1203): it tells a shopper what a tap does, in plain words, not a count of link kinds (the counts left out the
    // cards that open our 25 Days page, so they never added up).
    const own = rows.filter((p) => !p.link).length;
    const social = rows.some((p) => p.link === "social");
    const ours = rows.some((p) => p.link === "ours");
    qa.push({
      q: "Where can I shop the sponsors?",
      a: own === rows.length
        ? "Each sponsor on this page links to its own shop or website."
        : `Tap any card. It opens that sponsor's own website${social ? " or its Facebook or Instagram page" : ""}, where you can shop or get in touch.${ours ? ` A few with no page of their own yet open our ${TWENTY_FIVE_DAYS.name} page.` : ""}`,
    });
    return qa;
  }
  if (Object.prototype.hasOwnProperty.call(THEME_GUIDE_NAMES_1124, slug)) return themeGuideQa(THEME_GUIDE_NAMES_1124[slug], rows, priced, today);
  const search = searchPageBySlug(slug);
  if (search) return searchPageQa(search, rows, priced, today);
  const who = WHO[slug];
  if (!who) return [];
  // The page's own price sections (priceSectionId, shared with GiftGuideView.tsx), so each count equals its section head.
  const band = (id) => priced.filter((p) => priceSectionId(p.price) === id);
  // Owner 2026-11-23 (pop-up "Under 10"): the guide opens with "Stocking stuffers under $10"; its count is that head's.
  const stocking = band("stocking-stuffers");
  if (stocking.length) {
    qa.push({
      q: `What are good ${everydayWords("stocking stuffers")} for ${who} under $10?`,
      a: `This guide opens with ${plural(stocking.length, everydayWords("stocking stuffer"), everydayWords("stocking stuffers"))} under $10. ${stocking.length > NAMED ? "A few: " : ""}${list(giftsFirst(stocking).slice(0, NAMED).map((p) => named(p, today)))}.`,
    });
  }
  const under25 = band("under-25");
  if (under25.length) {
    qa.push({
      q: `What are good gifts for ${who} under $25?`,
      a: stocking.length
        ? `Besides the ${everydayWords("stocking stuffers")} under $10, this guide has ${plural(under25.length, "gift", "gifts")} from $10 to $25. ${under25.length > NAMED ? "A few: " : ""}${list(giftsFirst(under25).slice(0, NAMED).map((p) => named(p, today)))}.`
        : `This guide has ${plural(under25.length, "gift", "gifts")} under $25. ${under25.length > NAMED ? "A few: " : ""}${list(giftsFirst(under25).slice(0, NAMED).map((p) => named(p, today)))}.`,
    });
  }
  const to50 = band("25-to-50");
  if (to50.length) {
    qa.push({
      q: `What are good gifts for ${who} under $50?`,
      a: `Besides the under-$25 picks, this guide has ${plural(to50.length, "gift", "gifts")} from $25 to $50. ${to50.length > NAMED ? "A few: " : ""}${list(giftsFirst(to50).slice(0, NAMED).map((p) => named(p, today)))}.`,
    });
  }
  const la = rows.filter((p) => p.la);
  if (la.length) {
    qa.push({
      q: `Are there Louisiana gifts for ${who} in this guide?`,
      a: `Yes, ${plural(la.length, "gift", "gifts")} from Louisiana makers or Louisiana shops. ${la.length > NAMED ? "A few: " : ""}${list(la.slice(0, NAMED).map((p) => named(p, today)))}.`,
    });
  }
  if (priced.length) {
    qa.push({ q: "How current are the prices?", a: pricesCheckedAnswer(priced) });
  }
  return qa;
}

/** "Black Friday: up to 50% off" -> "up to 50% off" (the day's name is already the question's). */
const dealWords = (deal) => String(deal ?? "").replace(/^[^:]{0,40}\b(?:Friday|Monday|Cyber|Week)\b[^:]{0,20}:\s+/i, "").trim();

/**
 * A deals day (Black Friday, Cyber Monday). `deals`: the deals file's rows ({ event, brand, deal, ends?, code? }); only
 * the day's Top deals cards that still show on `today` are named (liveDeals with `listed.storeCodes`, the page's own
 * rule: through their end day, a code's end counting, or Dec 1 with none). `listed`: the day page's other two sections
 * on `today`, its Discount codes cards and store Sales (giftGuideDealCounts.ts dealDayParts; the pre-JS body reads them
 * from seo-data's dealParts), so "on this page" counts exactly what the page's three sections and the guides menu
 * count (guide train p 11-23: the Q&A said "19 deals right now" beside the menu's 61, which also counts the codes and
 * sales).
 */
export function dealsDayQa(slug, deals, today, listed) {
  const day = DEAL_EVENTS.find((e) => e.id === slug && e.kind === "deals");
  if (!day) return [];
  const shown = dealsIn(liveDeals(Array.isArray(deals) ? deals : [], today, listed?.storeCodes ?? []), slug);
  // Owner pop-up 11-24: the store sales and the steals (one item each, by category) are separate sections; "top deals"
  // here are the store sales, and the steals are counted on their own.
  const live = shown.filter((d) => !isSteal(d));
  const steals = shown.length - live.length;
  const codes = Math.max(0, Number(listed?.codes) || 0);
  const sales = Math.max(0, Number(listed?.sales) || 0);
  const total = live.length + steals + codes + sales;
  // Holiday Deals (owner 11-30): no single day, so no "When is ... 2026?" question.
  const qa = day.holiday ? [] : [{ q: `When is ${day.title} 2026?`, a: `${day.title} is ${longDate(day.day)}.` }];
  // Audit 12-1 #86: "Holiday" is a common word mid-sentence ("What holiday deals ..."), not a day's name.
  // Owner 2026-12-29: just "deals" once the holidays are over, as the page's own name (dealsPageName).
  const name = !day.holiday ? `${day.title} ` : guideSeasonOver() ? "" : `${day.title.toLowerCase()} `;
  if (total === 0) {
    qa.push({ q: `What ${name}deals are on this page?`, a: `The ${name}deals on this page have ended.` });
    return qa;
  }
  const parts = [
    live.length ? plural(live.length, "big store sale", "big store sales") : "",
    steals ? plural(steals, "steal", "steals") : "",
    codes ? plural(codes, "discount code", "discount codes") : "",
    sales ? plural(sales, "sale", "sales") : "",
  ].filter(Boolean);
  const lines = live.slice(0, NAMED).map((d) => (dealWords(d.deal) ? `${d.brand} (${dealWords(d.deal)})` : d.brand));
  const top = live.length === 0 ? "" : live.length === 1 ? ` The big store sale is ${lines[0]}.` : ` The big store sales ${live.length > NAMED ? "include" : "are"} ${list(lines)}.`;
  qa.push({
    q: `What ${name}deals are on this page?`,
    a: `${parts.length > 1 ? `${total} right now: ${list(parts)}.` : `${parts[0]} right now.`}${top}`,
  });
  if (live.length === 0) return qa;
  const ending = live
    .map((d) => ({ brand: d.brand, ends: dealEnds(d, listed?.storeCodes ?? []) }))
    .filter((d) => d.ends)
    .sort((a, b) => (a.ends < b.ends ? -1 : a.ends > b.ends ? 1 : 0));
  // The no-end-date line only while such a deal can still show (dealShows: through RETITLE_AFTER).
  const noEnd = today <= RETITLE_AFTER;
  qa.push({
    q: `When do the ${name}store sales end?`,
    a: ending.length
      ? `It depends on the store. ${list(ending.slice(0, 3).map((d) => `${possessive(d.brand)} ends ${monthDay(d.ends)}`))}.${noEnd ? ` A deal with no end date stays listed through ${monthDay(RETITLE_AFTER)}.` : ""}`
      : `None of these stores gave an end date, so each deal stays listed through ${monthDay(RETITLE_AFTER)}.`,
  });
  return qa;
}

/**
 * A deals day's Discount codes and Sales counts on `today` from seo-data's dealParts rows ([first day, codes, sales], one
 * per change; src/prerender/seoData.ts): the last row starting on or before `today`, or zeros before the first.
 */
export function dealPartsOn(rows, today) {
  let at = null;
  for (const r of Array.isArray(rows) ? rows : []) if (Array.isArray(r) && r[0] <= today) at = r;
  return at ? { codes: Number(at[1]) || 0, sales: Number(at[2]) || 0 } : { codes: 0, sales: 0 };
}

/** Small Business Saturday. `shops`: { name, town, category, ships } (giftGuideSmallBiz.json); `categories`: their order. */
export function smallBizQa(shops, categories) {
  const day = DEAL_EVENTS.find((e) => e.kind === "small-biz");
  const rows = (Array.isArray(shops) ? shops : []).filter((s) => s && s.name);
  const qa = [{ q: `When is ${day.title} 2026?`, a: `${day.title} is ${longDate(day.day)}.` }];
  if (rows.length === 0) return qa;
  const more = rows.length - NAMED;
  qa.push({
    q: "Which Louisiana small businesses are on this page?",
    // Guide train p 11-23: the guides menu's number also counts the approved Featured local businesses listed after the
    // sponsors (a live read the pre-JS body cannot make), so this names what its number counts: the sponsors.
    a: `The ${plural(rows.length, "Louisiana business", "Louisiana businesses")} that sponsor ${TWENTY_FIVE_DAYS.name}, including ${list(rows.slice(0, NAMED).map((s) => (s.town ? `${s.name} (${s.town})` : s.name)))}${more > 0 ? `, plus ${more} more` : ""}. Any Featured local businesses are listed after them.`,
  });
  const ships = rows.filter((s) => s.ships === "ships").length;
  qa.push({
    q: "Can I order from these shops online?",
    a: ships === rows.length ? "Yes, every sponsor ships." : ships === 0 ? "The sponsors sell locally, in their own towns." : `${ships} of the sponsors ship. The other ${rows.length - ships} sell locally, in their own towns.`,
  });
  const order = Array.isArray(categories) ? categories : [];
  const counts = order.map((c) => [c, rows.filter((s) => s.category === c).length]).filter(([, n]) => n > 0);
  if (counts.length) qa.push({ q: "What kinds of businesses are listed?", a: `By kind, the sponsors are ${list(counts.map(([c, n]) => `${c} (${n})`))}.` });
  return qa;
}

/** An event's date words for inside parentheses: no year, and no nested "(...)" ("Nov 20-Dec 24, many dates"; guide audit 1123 #17). */
const eventDates = (dates) => String(dates).replace(/, \d{4}\b/g, "").replace(/\s*\(([^)]*)\)/g, ", $1");

/** The Holiday Hub (/holidays): lights not over, and events with a confirmed date still ahead or on. */
/**
 * V-565 (audit 12-3): the answers name places from different parts of the state, not the first few Lafayette spots: one
 * per region in turn (the list's own order inside each region), up to `n`.
 */
function acrossRegions(items, n) {
  const groups = new Map();
  for (const i of items) groups.set(i.region ?? "", [...(groups.get(i.region ?? "") ?? []), i]);
  const lists = [...groups.values()];
  const out = [];
  for (let k = 0; out.length < n && lists.some((l) => l.length > k); k++) {
    for (const l of lists) if (l[k] && out.length < n) out.push(l[k]);
  }
  return out;
}

export function holidayHubQa(lights, events, today) {
  const ls = filterLights(Array.isArray(lights) ? lights : [], {}, today);
  const place = (i) => (i.city ? `${i.name} (${i.city})` : i.name);
  const qa = [];
  if (ls.length) {
    qa.push({
      q: "Where can I see Christmas lights in Louisiana?",
      a: `This page lists ${plural(ls.length, "light display", "light displays")} across Louisiana, including ${list(acrossRegions(ls, NAMED).map(place))}.`,
    });
    const free = ls.filter((l) => l.cost === "free");
    if (free.length) qa.push({ q: "Are there free Christmas lights in Louisiana?", a: `Yes, ${free.length} of them are free, including ${list(acrossRegions(free, 3).map(place))}.` });
    const drive = ls.filter((l) => l.format === "drive-through" || l.format === "both");
    if (drive.length) qa.push({ q: "Where are drive-through Christmas lights in Louisiana?", a: `${list(acrossRegions(drive, NAMED).map(place))}.` });
  }
  const evs = filterEvents(Array.isArray(events) ? events : [], {}, today)
    .filter((e) => !e.tba && e.start && e.dates)
    .sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
  if (evs.length) {
    qa.push({
      q: "What holiday events are coming up in Louisiana?",
      a: `On now or coming up: ${list(evs.slice(0, NAMED).map((e) => `${e.name}${e.city ? ` in ${e.city}` : ""} (${eventDates(e.dates)})`))}.`,
    });
  }
  return qa.slice(0, 5);
}

/** FAQPage JSON-LD for a page's Q&A (the same words the page shows), or null with none. */
export function faqPageLd(qa) {
  if (!Array.isArray(qa) || qa.length === 0) return null;
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: qa.map(({ q, a }) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })),
  };
}

const esc = (v) =>
  String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/** The pre-JS section (api/share.ts puts it at the end of the page's <main>), or "" with no Q&A. */
export function qaSectionHtml(qa, updated, byline) {
  if (!Array.isArray(qa) || qa.length === 0) return "";
  const items = qa.map(({ q, a }) => `<dt>${esc(q)}</dt><dd>${esc(a)}</dd>`).join("");
  const line = [updatedLine(updated), byline].filter(Boolean).map(esc).join(" · ");
  return `<section id="guide-qa" aria-labelledby="guide-qa-title" data-guide-qa=""><h2 id="guide-qa-title">${esc(QA_TITLE)}</h2><dl>${items}</dl>${line ? `<p>${line}</p>` : ""}</section>`;
}

/** A page body (seoBodies.mjs page()) with the section added at the end of its <main>. */
export function withQaSection(body, section) {
  if (!section) return body;
  const at = body.lastIndexOf("</main>");
  return at < 0 ? body + section : body.slice(0, at) + section + body.slice(at);
}
