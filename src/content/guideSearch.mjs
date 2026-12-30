/**
 * Google search setup for the live gift guide pages (owner 2026-11-23 ~8:50 PM, "Google search setup": the guide pages
 * had ~3 Google visitors in 4 days). Live audit 11-23 (curl of the prerendered HTML): every guide's <title> was just its
 * name ("Gifts for Her — Helpr": no year, no "Christmas", no price words), the descriptions ran past 155 characters,
 * the pre-JS intro was one generic count line, and Her linked only Him, Kids and the deals days linked no other guide.
 *
 * This module holds the search words for those pages, read by the head (giftGuidePageMeta.mjs), the pre-JS body
 * (seoBodies.mjs) and the page's own visible intro (GuideQa.tsx), so the three cannot drift. Every claim is checked
 * against the picks: each guide has picks under $10, $25 and $50 and a price on every pick (the budget filter), Kids
 * has its Age and Price filters, and each guide holds Louisiana gifts (Saints, LSU, Cajun books...). The og:title
 * (the Facebook headline the owner shares) is NOT changed here.
 * Guard: src/test/guideSearchHead1123.test.ts. Types: guideSearch.d.mts.
 */

import { guideSeasonOver } from "../lib/guideSeason.mjs";

/**
 * Our own seasonal words said for any day of the year, once the holidays are over (owner 2026-12-29, "Christmas is
 * over"): "Christmas gifts for him under $25" reads "Gifts for him under $25", "stocking stuffers" "little gifts", and a
 * title drops its year. The stored words stay the Christmas ones, so they come back with the season (guideSeason.mjs).
 * Only for words we wrote: never pass it a product's name. Guard: src/test/christmasIsOver1229.test.tsx.
 */
export const everydayWords = (text) => (guideSeasonOver() ? toEveryday(text) : text);
const START = "(^|[.:!?] )";
function toEveryday(text) {
  return String(text)
    .replace(/ 2026: Christmas ideas\b/, ": ideas")
    .replace(/: Christmas 2026 ideas\b/, ": ideas for any day")
    .replace(/: Christmas 2026\b/, "")
    .replace(/: 2026 ideas\b/, ": ideas")
    .replace(/, small enough for a stocking\b/g, "")
    .replace(/\bStocking stuffer/g, "Little gift")
    .replace(/\bstocking stuffer/g, "little gift")
    .replace(new RegExp(`${START}(?:Christmas|Holiday) (\\w)(?=\\w*)`, "g"), (_m, at, next) => at + next.toUpperCase())
    .replace(/\b(?:Christmas|[Hh]oliday) (?=gifts?\b|ideas\b|sales\b)/gi, "")
    .replace(/ 2026(?=:| \||$)/g, "");
}
/** A record of our words whose `keys` read through everydayWords every time they are asked for. */
export const withEverydayWords = (words, keys) =>
  Object.defineProperties({ ...words }, Object.fromEntries(keys.filter((k) => words[k] !== undefined).map((k) => [k, { enumerable: true, configurable: true, get: () => everydayWords(words[k]) }])));

/**
 * Every gift guide page's <title> ends with the full brand (lead 2026-11-26, owner "make us well known in Google"):
 * "Helpr" alone is another company's name on Google (hellohelpr.com, SEO plan 11-19), and brand searches already put
 * us at position 1.7, so the full name rides on every guide title. The rest of the app keeps " — Helpr" (F064/F137).
 * Guard: src/test/guideTitlesFullBrand1126.test.ts.
 */
export const GUIDE_TITLE_SUFFIX = " | Louisiana Helpr";

/** Her, Him and Kids: the <title> (sentence case, ending GUIDE_TITLE_SUFFIX), the "who" words of the description, and the visible intro. */
const GUIDE_SEARCH_WORDS = {
  her: {
    title: "Gifts for her 2026: Christmas ideas under $25 & $50 | Louisiana Helpr",
    who: "for her",
    intro:
      "Christmas gift ideas for her, from stocking stuffers under $10 to gifts under $25, $50 and $100, with Louisiana gifts mixed in. Each gift shows the price we last checked and links straight to the store that sells it.",
  },
  him: {
    title: "Gifts for him 2026: Christmas ideas under $25 & $50 | Louisiana Helpr",
    who: "for him",
    intro:
      "Christmas gift ideas for him, from stocking stuffers under $10 to gifts under $25, $50 and $100, with Louisiana gifts mixed in. Each gift shows the price we last checked and links straight to the store that sells it.",
  },
  kids: {
    title: "Christmas gifts for kids 2026: by age & price | Louisiana Helpr",
    who: "for kids",
    intro:
      "Christmas gifts for kids, from stocking stuffers to gifts under $25 and $50, with a few Louisiana books and toys mixed in. Filter by age and price to narrow the list, and every gift links straight to the store that sells it.",
  },
};

export const GUIDE_SEARCH = Object.fromEntries(Object.entries(GUIDE_SEARCH_WORDS).map(([slug, words]) => [slug, withEverydayWords(words, ["title", "intro"])]));

/** The deals days' <title>s (the phrase people search, "Black Friday deals 2026", first). Their banner and og:title stay their pageTitle. */
export const DEAL_DAY_SEARCH_TITLES = {
  "black-friday": "Black Friday deals 2026 + discount codes | Louisiana Helpr",
  "cyber-monday": "Holiday deals 2026 + discount codes | Louisiana Helpr",
  "small-business-saturday": "Small Business Saturday 2026: Louisiana shops | Louisiana Helpr",
};

/** The main guide and deals pages, linked from each other in the pre-JS body (each page leaves itself out). */
export const GUIDE_CROSS_LINKS = [
  ["her", "Gifts for Her"],
  ["him", "Gifts for Him"],
  ["kids", "Gifts for Kids"],
  ["black-friday", "Black Friday Deals"],
  ["small-business-saturday", "Small Business Saturday"],
  ["cyber-monday", "Holiday Deals"],
];

/** The longest description Google shows before cutting it. */
export const MAX_DESCRIPTION = 155;

/**
 * A searchable guide's description: its count, the price words and its first lead pick, at most MAX_DESCRIPTION
 * characters (the closing line, then the lead pick, drop when it would run over). `null` when `slug` is not one of
 * GUIDE_SEARCH or it holds no picks.
 */
export function guideSearchDescription(slug, count, leadName) {
  const s = Object.prototype.hasOwnProperty.call(GUIDE_SEARCH, slug) ? GUIDE_SEARCH[slug] : null;
  const n = Number(count) || 0;
  if (!s || n <= 0) return null;
  const lead = String(leadName ?? "").trim();
  const head = everydayWords(`${n} Christmas gift ideas ${s.who}: stocking stuffers under $10, gifts under $25 and $50`);
  const tries = [
    ...(lead ? [`${head}, and favorites like ${lead}.`] : []),
    `${head}. Each pick shows a price we checked.`,
    `${head}.`,
  ];
  return tries.find((t) => t.length <= MAX_DESCRIPTION) ?? tries[tries.length - 1];
}
