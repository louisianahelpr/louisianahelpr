/**
 * Declutter haul-away: the two pure pieces My listings needs at render (the
 * Post a Job link and "in N days"). Kept apart from ./haulAwayParam (the
 * predicates the server rule pins, loaded with ./haulAway) so the Declutter
 * screen imports nothing that Post a Job's haul-away code also imports: a
 * module two signed-in chunks share lands in the signed-in-shared chunk on
 * /posts' critical path (Q178).
 */
import type { HaulAwayRow } from "@/lib/declutter/haulAwayParam";
import type { DeliverySize } from "@/lib/declutter/api";

/** Most items one haul-away takes (the server refuses more: haul_away_too_many). */
export const HAUL_AWAY_MAX_ITEMS = 10;

/** The Post a Job link for these items. */
export function haulAwayPostJobPath(itemIds: string[]): string {
  return `/post-job?haulAway=${itemIds.slice(0, HAUL_AWAY_MAX_ITEMS).join(",")}`;
}

/**
 * DEC-542 (fix queue 12-03): the pay Post a Job suggests for these items, so the Haul it away card can say it before
 * the seller taps. The same numbers as ./haulAway's haulAwayPayDollars (per item by size, at least $40 a trip),
 * restated rather than imported so the Declutter screen shares no module with Post a Job's haul-away code (Q178);
 * src/test/fixQueue1203/q4-81.test.tsx keeps the two equal. At most 10 items, so the $1,000 job cap never applies.
 */
const HAUL_AWAY_SUGGEST_EACH: Record<DeliverySize, number> = { small: 15, large: 35, xl: 60 };
/** One trip is worth at least this much (H4, owner to confirm the price). */
export const HAUL_AWAY_MIN_SUGGEST = 40;

function haulAwayItemsSum(sizes: readonly DeliverySize[]): number {
  return sizes.slice(0, HAUL_AWAY_MAX_ITEMS).reduce((n, s) => n + (HAUL_AWAY_SUGGEST_EACH[s] ?? HAUL_AWAY_SUGGEST_EACH.large), 0);
}

export function haulAwaySuggestedPay(sizes: readonly DeliverySize[]): number {
  return Math.max(HAUL_AWAY_MIN_SUGGEST, haulAwayItemsSum(sizes));
}

/**
 * FTUD-101: true when the suggestion is the one-trip minimum, not the items' own sum (one small item suggests $40,
 * next to a $5 delivery). The card then says why: one trip, any distance, two stops.
 */
export function haulAwayAtMinimum(sizes: readonly DeliverySize[]): boolean {
  return haulAwayItemsSum(sizes) < HAUL_AWAY_MIN_SUGGEST;
}

/** Whole days until a too-soon item can be hauled (at least 1). */
export function daysUntil(iso: string | null, now = Date.now()): number {
  if (!iso) return 1;
  return Math.max(1, Math.ceil((Date.parse(iso) - now) / 86_400_000));
}

/**
 * DEC-541: the item ids "Finish booking" re-posts. One unpaid haul-away can take several items on one job, and
 * releasing it frees them all, so every unpaid row on that job goes on the new post, not just the row tapped.
 */
export function finishBookingIds(row: HaulAwayRow, rows: readonly HaulAwayRow[] = []): string[] {
  if (!row.job_id) return [row.item_id];
  const ids = rows.filter((r) => r.job_id === row.job_id && r.state === "unpaid").map((r) => r.item_id);
  return ids.includes(row.item_id) ? ids : [row.item_id, ...ids];
}

/**
 * DEC-541: the first unpaid row on its job carries Finish booking / Put back; the others say they're part of it.
 * `shown` (the item ids on screen, e.g. a Selling search's matches) picks the lead from the rows the seller can see,
 * so a search that hides the job's first item never leaves the job without its buttons. `n` counts the whole job.
 */
export function haulJobLead(row: HaulAwayRow, rows: readonly HaulAwayRow[] = [], shown?: ReadonlySet<string>): { lead: boolean; n: number } {
  if (!row.job_id) return { lead: true, n: 1 };
  const same = rows.filter((r) => r.job_id === row.job_id && r.state === "unpaid");
  const first = same.find((r) => !shown || shown.has(r.item_id));
  return { lead: !first || first.item_id === row.item_id, n: Math.max(same.length, 1) };
}
