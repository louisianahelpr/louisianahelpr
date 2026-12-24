import { inGuideLang } from "./giftGuidesLang";

/**
 * The words of the small business list's sort (owner 2026-11-22, "Let them filter z-a and a-z"): the first choice keeps
 * the list's own order. Read by GiftGuideDeals.tsx.
 */
export type SbsWords = typeof SBS_WORDS_EN;
const SBS_WORDS_EN = {
  sortLabel: "Sort",
  sortLabelActive: (order: string) => `Sort, ${order}`,
  sortCategory: "By category",
  sortAz: "Name: A to Z",
  sortZa: "Name: Z to A",
} as const;
export const SBS_WORDS: SbsWords = inGuideLang(SBS_WORDS_EN, "sbs");
