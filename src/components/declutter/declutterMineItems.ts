/**
 * My Declutter's rows (the phone menu under the profile photo, sectionMine.ts): one per list, and Saved under Buying
 * (FTU-1058: a returning buyer had to scroll to the end of Buying, or catch the heart's toast, to find what they saved).
 * Saved shows only while something is saved, with how many in its label. Guard: src/test/fixQueue1203/q4-15-review.test.tsx.
 */
import type { SectionMineMenu } from "@/components/sections/sectionMine";
import { SAVED_LIST_PATH } from "./declutterLightActions";

export interface DeclutterMineList { value: string; label: string; count?: number; quiet?: number }

export function declutterMineItems(lists: readonly DeclutterMineList[], savedCount: number, savedLabel: (n: number) => string): SectionMineMenu["items"] {
  return lists.flatMap((l) => {
    const row = { key: l.value, label: l.label, to: `/declutter?tab=${l.value}`, count: l.count, quiet: l.quiet };
    return l.value === "buying" && savedCount > 0 ? [row, { key: "saved", label: savedLabel(savedCount), to: SAVED_LIST_PATH }] : [row];
  });
}
