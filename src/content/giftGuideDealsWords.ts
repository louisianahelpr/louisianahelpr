/**
 * The deals days' words in the reader's language (FTU-1507). giftGuideDeals.mjs is plain JavaScript that api/share.ts,
 * the prerender and the sitemap scripts read in Node, always in English, so the Spanish wrap sits here for the pages:
 * import DEALS_WORDS from this file in a component, from giftGuideDeals.mjs anywhere else.
 */
import { DEALS_WORDS as DEALS_WORDS_EN } from "./giftGuideDeals.mjs";
import { SMALL_BIZ_WORDS as SMALL_BIZ_WORDS_EN } from "./giftGuideSmallBiz.mjs";
import { inGuideLang } from "./giftGuidesLang";

export const DEALS_WORDS: typeof DEALS_WORDS_EN = inGuideLang(DEALS_WORDS_EN, "deals");
export const SMALL_BIZ_WORDS: typeof SMALL_BIZ_WORDS_EN = inGuideLang(SMALL_BIZ_WORDS_EN, "smallBiz");

/** The words on a store's code or sale card. */
export type CardWords = typeof CARD_WORDS_EN;
const CARD_WORDS_EN = {
  codesTitle: "Discount codes",
  salesTitle: "Sales",
  openSite: (store: string) => `Open ${store} site`,
  copyCode: (code: string) => `Copy code ${code}`,
  copied: "Copied",
  moreSales: (n: number) => `+${n} more`,
  moreCodes: (n: number) => `+${n} more ${n === 1 ? "code" : "codes"}`,
};
export const CARD_WORDS: CardWords = inGuideLang(CARD_WORDS_EN, "dealCards");

/** Titles kept in the data (a day page's name, a deal category): said in the reader's language, English when unknown. */
export type DealNames = typeof DEAL_NAMES_EN;
const DEAL_NAMES_EN = { name: (english: string) => english };
export const DEAL_NAMES: DealNames = inGuideLang(DEAL_NAMES_EN, "dealNames");

/** The small headings and labels around a guide's list. */
export type GuideBitsWords = typeof GUIDE_BITS_EN;
const GUIDE_BITS_EN = {
  shoppingFor: "Shopping for",
  everyone: "Everyone",
  relation: (label: string) => label,
  popularSearches: "Popular searches",
  moreSearches: "More gift searches",
  /** The accessible name of a link to a business's Facebook or Instagram. */
  onSite: (name: string, site: string) => `${name} on ${site}`,
  hideTip: "Hide this tip",
  gotItHideTip: "Got it, hide this tip",
};
export const GUIDE_BITS: GuideBitsWords = inGuideLang(GUIDE_BITS_EN, "bits");
