import { giftGuides as G } from "@/content/giftGuides";
import { louisianaToday } from "@/content/giftGuideExtras1120";
import { filterKids, kidsSelectionCount, type KidTags, type KidsSelection } from "@/content/giftGuideKidsFilter";

/**
 * The guide's gift count under its banner (holistic review 11-18 L3). Audit 11-30 #58: with a Kids chip on, how many of
 * the guide's gifts show ("134 of 278 gifts"); otherwise the plain count. Kept out of GiftGuideView.tsx so that file
 * stays under the component-size threshold (src/test/componentSizeRatchet.test.ts).
 * Guard: src/test/giftGuideKidsFilters1123.test.tsx ('#58').
 */
export function guideItemCountLabel<P extends { href: string; price?: number; priceAt?: string }>(
  picks: P[],
  kids: { sel: KidsSelection; tags: KidTags } | undefined,
): string {
  if (kids && kidsSelectionCount(kids.sel) > 0) {
    return G.filterShown(filterKids(picks, kids.sel, kids.tags, louisianaToday(new Date())).length, picks.length);
  }
  return G.itemCount(picks.length);
}
