/**
 * My Declutter's rows (the phone menu under the profile photo, sectionMine.ts): one per list, and Saved under Buying
 * (FTU-1058: a returning buyer had to scroll to the end of Buying, or catch the heart's toast, to find what they saved).
 * Saved shows only while something is saved, with how many in its label. Guard: src/test/fixQueue1203/q4-15-review.test.tsx.
 */
import type { SectionMineMenu } from "@/components/sections/sectionMine";
import { SAVED_LIST_PATH } from "./declutterLightActions";
import type { MsgKey } from "@/lib/i18n/en";

export interface DeclutterMineList { value: string; label: string; count?: number; quiet?: number; caption?: string }

/**
 * FTU-0174 / FTU-1313 (fix queue 12-03): what each list holds, in plain words. A caption under each My Declutter row
 * and the same words as each tab's hover title on desktop, so "Deliver for pay", "Wanted" and "Free" explain themselves.
 * On the tab row, V-202's withTabHints (declutterTabRow.tsx) then gives Deliver, Wanted and Free their own line, so
 * these captions show on Buying and Selling there.
 */
export const DECLUTTER_TAB_CAPTIONS: Record<string, MsgKey> = {
  buying: "decl.cap.buying",
  selling: "decl.cap.selling",
  deliver: "decl.cap.deliver",
  wanted: "decl.cap.wanted",
  free: "decl.cap.free",
};

/** FTU-1313: the menu is "My Declutter", so lists that are not the member's own say so (the tab row keeps its one word). */
export const DECLUTTER_MINE_LABELS: Record<string, MsgKey> = { deliver: "decl.mine.deliver", free: "decl.mine.free" };

export function declutterMineItems(lists: readonly DeclutterMineList[], savedCount: number, savedLabel: (n: number) => string): SectionMineMenu["items"] {
  return lists.flatMap((l) => {
    const row = { key: l.value, label: l.label, to: `/declutter?tab=${l.value}`, count: l.count, quiet: l.quiet, caption: l.caption };
    return l.value === "buying" && savedCount > 0 ? [row, { key: "saved", label: savedLabel(savedCount), to: SAVED_LIST_PATH }] : [row];
  });
}

/** DEC-034: My Declutter ends with the way to your saved searches (Jobs' Browse has its own entry; Declutter had none). */
export const SAVED_SEARCHES_PATH = "/profile?tab=saved_searches";
export function withSavedSearchesRow(menu: SectionMineMenu, label: string): SectionMineMenu {
  return { ...menu, items: [...menu.items, { key: "saved_searches", label, to: SAVED_SEARCHES_PATH }] };
}
