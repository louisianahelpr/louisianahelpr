/**
 * Vinted vs Declutter part 2 #10: an item page look counts toward Browse's "Because you looked at <category>" row (on
 * this device, lookedCategoriesStore.ts). Out of DeclutterItemView for its size (componentSizeRatchet).
 *
 * The counter loads on use, not with the item page (Q178 critical-path budget), through loadModule, so no work runs
 * inside Vite's import wrapper (dynamicImportThenDoesNoWork.test.ts).
 */
import { useEffect } from "react";
import { loadModule, untilReload } from "@/lib/loadModule";

const lookedStore = () => loadModule(() => import("@/lib/declutter/lookedCategoriesStore"));

/** Counts one look at `category` per item view; null (not viewable, no category) counts nothing. */
export function useNoteLookedCategory(category: string | null, itemId: string): void {
  useEffect(() => {
    if (!category) return;
    lookedStore().then((m) => m ?? untilReload()).then((m) => m.noteLookedCategory(category))
      .catch((e) => { console.warn("[declutter] could not note the looked-at category", e); });
  }, [category, itemId]);
}
