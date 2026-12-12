/**
 * The device-only counts behind Browse's "Because you looked at <category>" row (lookedCategories.ts). Its own module:
 * the item page only counts a look, and with becauseYouLooked in the same file the bundler put Browse's row logic in
 * decl-item-first, on every cold item page (Q178, scripts/perf/critical-path-budget.json).
 */
const KEY = "lh.declutter.lookedCategories.v1";
/** At most this many categories are kept; the least looked-at one drops first. */
const KEEP = 12;

export function readLookedCategories(): Record<string, number> {
  try {
    const raw = typeof localStorage === "undefined" ? null : localStorage.getItem(KEY);
    const v = raw ? (JSON.parse(raw) as unknown) : null;
    if (!v || typeof v !== "object" || Array.isArray(v)) return {};
    const out: Record<string, number> = {};
    for (const [k, n] of Object.entries(v as Record<string, unknown>)) if (typeof n === "number" && Number.isFinite(n) && n > 0) out[k] = n;
    return out;
  } catch {
    // A full or blocked storage (private mode) just means no row: nothing a shopper could act on.
    return {};
  }
}

/** Counts one look at an item in `category` (the item page calls this once per item view). */
export function noteLookedCategory(category: string | null | undefined): void {
  if (!category) return;
  try {
    const cur = readLookedCategories();
    cur[category] = (cur[category] ?? 0) + 1;
    const kept = Object.entries(cur).sort((a, b) => b[1] - a[1]).slice(0, KEEP);
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(kept)));
  } catch {
    // Storage full or blocked: the look is not counted, and Browse simply shows no row for it.
  }
}
