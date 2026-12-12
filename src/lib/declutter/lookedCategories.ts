/**
 * Vinted vs Declutter part 2 #10 (owner 12-12, "Build all 17"): Browse's "Because you looked at <category>" row, from
 * the categories the member viewed (counted on this device when an item page opens) or hearted (their saved items).
 * Nothing leaves the device: the counts live in localStorage, and the row is cut from the list Browse already loaded
 * (no extra request). Guard: src/lib/declutter/lookedCategories.test.ts.
 */
export { noteLookedCategory, readLookedCategories } from "./lookedCategoriesStore";

/** A row needs at least this many listings, and shows at most ROW_MAX. */
export const LOOKED_ROW_MIN = 3;
export const LOOKED_ROW_MAX = 10;
/** A heart says more than a look. */
const HEART_WEIGHT = 2;

export interface LookedCandidate { id: string; seller_id: string; status: string; category: string; is_seed?: boolean | null }

/**
 * The row: the best-scored category (looks + 2 per heart) that has at least LOOKED_ROW_MIN live listings that are not
 * the viewer's own, not test listings and not already in a row above (`exclude`), with those listings in Browse's
 * order. Null when no category qualifies.
 */
export function becauseYouLooked<T extends LookedCandidate>(
  items: readonly T[], looked: Readonly<Record<string, number>>, heartedIds: ReadonlySet<string>, viewerId: string | null,
  exclude: ReadonlySet<string> = new Set(),
): { category: string; items: T[] } | null {
  const score = new Map<string, number>();
  for (const [c, n] of Object.entries(looked)) score.set(c, (score.get(c) ?? 0) + n);
  for (const it of items) if (heartedIds.has(it.id) && it.category) score.set(it.category, (score.get(it.category) ?? 0) + HEART_WEIGHT);
  const ranked = [...score.entries()].filter(([, s]) => s > 0).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  for (const [category] of ranked) {
    const row = items.filter((i) => i.category === category && i.status === "live" && i.is_seed !== true
      && i.seller_id !== viewerId && !exclude.has(i.id));
    if (row.length >= LOOKED_ROW_MIN) return { category, items: row.slice(0, LOOKED_ROW_MAX) };
  }
  return null;
}
