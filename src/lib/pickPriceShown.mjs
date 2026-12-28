/**
 * Whether a gift-guide pick shows its price on `today` (YYYY-MM-DD, Louisiana), and the dollars it shows. ONE rule for
 * the card (src/components/giftGuides/PickPrice.tsx: "~$24") and the guide's JSON-LD (src/lib/seoBodies.mjs
 * giftGuideItemListLd: an Offer only where the card shows a current price, at the same rounded dollars), so structured
 * data never states a price the page does not show (Google: "Don't mark up content that is not visible to readers").
 * Two questions, two functions (audit 12-27 PUB-01: on Jan 1 every guide lost its prices, price sections and sort at once
 * while still promising one on every gift):
 *   pickPriceCurrent: checked in the last PRICE_MAX_AGE_DAYS. Reads "~$24", and may be an Offer in the page data.
 *   pickPriceShown:   checked on a real day, however long ago. An older one reads with its day, "~$24 on Nov 24", so it is
 *                     never passed off as today's price; the price sections, sort and filters go by it.
 * Plain ESM: api/share.ts imports it through seoBodies.mjs.
 * Holiday audit 1121 (High): the limit was 3 days and nothing refreshes the files on a schedule (prices are re-imported
 * by hand, scripts/gift-guide-picks.mjs), so every price checked Nov 21 went blank on Wed Nov 25, the week of Black
 * Friday, and the price sections and sort fell apart with them. The limit is now 30 days: each list still says "Prices
 * checked <days>, may change" (PricesAsOf), and scripts/gift-guide-price-age.mjs exits 1 once the newest check is
 * 2+ days old so the refresh is noticed long before a price needs its day. The import keeps its own 3-day limit
 * (scripts/giftGuidePrice.mjs). Never an invented price.
 * Guards: src/test/giftGuideStructuredData1121.test.ts, src/test/audit1227/pubPrices.test.tsx.
 */
export const PRICE_MAX_AGE_DAYS = 30;

const dayNumber = (ymd) => Date.parse(`${ymd}T12:00:00Z`) / 86400000;

const priceAge = (price, priceAt, today) => {
  if (!price || !(price > 0) || !priceAt || !/^\d{4}-\d{2}-\d{2}$/.test(priceAt)) return -1;
  return dayNumber(today) - dayNumber(priceAt);
};

/** Whether the card shows a price at all: one somebody read, on a day that is not in the future. */
export const pickPriceShown = (price, priceAt, today) => priceAge(price, priceAt, today) >= 0;

/** Whether that price is recent enough to read as today's ("~$24", no day). An older one always carries its day. */
export function pickPriceCurrent(price, priceAt, today) {
  const age = priceAge(price, priceAt, today);
  return age >= 0 && age <= PRICE_MAX_AGE_DAYS;
}

/** The whole dollars a shown price reads as ("~$24"): rounded, at least $1. */
export const shownDollars = (price) => Math.max(1, Math.round(Number(price) || 0));

/**
 * The price section a shown price falls in: ONE rule for the guide page's sections (GiftGuideView.tsx priceSections:
 * "Under $25 (47)", "$25 to $50 (45)") and the page's Q&A counts (src/lib/guideQa.mjs), so a "~$25" gift sits in
 * "$25 to $50" in both (guide audit 1123 #1: the Q&A counted it as under $25, Her 51 beside the page's 47).
 * Guard: src/test/guideAuditFixes1123.test.tsx.
 */
export const PRICE_SECTIONS = [
  // Owner 2026-11-23 (pop-up "Under 10"): every owner-list guide (Her, Him, Kids and their relationship views) opens with
  // "Stocking stuffers under $10", every pick whose card reads under $10, cheapest first; the price sections follow.
  // ONE rule: GiftGuideView.tsx pins this section first (in either price order) and guideQa.mjs counts it.
  // Guard: src/test/giftGuideStockingStuffers1123.test.tsx.
  { id: "stocking-stuffers", max: 10 },
  { id: "under-25", max: 25 },
  { id: "25-to-50", max: 50 },
  { id: "50-to-75", max: 75 },
  { id: "75-to-100", max: 100 },
  { id: "100-and-up", max: Infinity },
];

/** The first section of every owner-list guide (owner 2026-11-23): picks whose card reads under $10. */
export const STOCKING_SECTION_ID = "stocking-stuffers";

/** The section id ("stocking-stuffers", "under-25", "25-to-50", ...) of a shown price, by the dollars the card reads. */
export const priceSectionId = (price) => {
  const dollars = shownDollars(price);
  return PRICE_SECTIONS.find((s) => dollars < s.max).id;
};

/**
 * Audit 11-30 #106: two YYYY-MM-DD check days as one short span in `locale`: "Nov 21" (same day), "Nov 21–29" (same
 * month), "Nov 29–Dec 1"; in Spanish "21 nov", "21–29 nov", "29 nov–1 dic".
 * Here (FTU-1509, audit 12-03; plain ESM, already in the public-page-reads chunk) so the guides' list note (src/content/giftGuides.ts) and their Q&A
 * (src/lib/guideQa.mjs, which imports only .mjs) say the same days.
 */
export function checkedDays(first, last, locale) {
  const at = (ymd, o) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString(locale, { ...o, timeZone: "UTC" });
  const md = (ymd) => at(ymd, { month: "short", day: "numeric" }).replace(/\.$/, "");
  if (first === last) return md(first);
  if (first.slice(0, 7) === last.slice(0, 7)) {
    const d = (ymd) => at(ymd, { day: "numeric" });
    return locale === "en-US" ? `${md(first)}–${d(last)}` : `${d(first)}–${md(last)}`;
  }
  return `${md(first)}–${md(last)}`;
}

/** The day beside an older price: "Nov 24", with its year once that is not the year of `today` ("Nov 24, 2026", "24 nov 2026"). */
export function priceDay(priceAt, today, locale) {
  const day = checkedDays(priceAt, priceAt, locale);
  const year = priceAt.slice(0, 4);
  return year === today.slice(0, 4) ? day : `${day}${locale === "en-US" ? "," : ""} ${year}`;
}
