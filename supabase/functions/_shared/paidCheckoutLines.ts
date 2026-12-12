/**
 * The lines a seller's PAID card checkout takes (FTU-1761). Mirrors declutter_start_checkout: when an unexpired priced
 * line waits, a free claim ($0, not a trade) is left out, because it has its own free card
 * (declutter_checkout_free). Trades (source 'swap') stay, as in the SQL. With no priced line waiting, every line stays.
 * Used wherever the paid checkout is priced or checked (ship-rates, the pickup-way checks of declutter-checkout), so
 * they read the same lines the RPC does.
 *
 * Pure (no Deno, no network) so vitest can prove it: src/test/paidCheckoutLines.test.ts.
 */
export type CartLineRule = { price_cents: number; source: string | null; checkout_by?: string | null };

export function paidCheckoutLines<T extends CartLineRule>(lines: readonly T[], nowMs: number = Date.now()): T[] {
  const live = (l: T) => !l.checkout_by || Date.parse(l.checkout_by) > nowMs;
  const hasPaid = lines.some((l) => l.price_cents > 0 && live(l));
  return lines.filter((l) => !hasPaid || l.price_cents > 0 || l.source === "swap");
}

/** declutter_hold_length(price, source): free claim 48 h, Buy now 30 min, anything else (an accepted offer) 24 h. */
export function holdLengthMs(priceCents: number, source: string | null): number {
  const HOUR = 3_600_000;
  if (priceCents === 0) return 48 * HOUR;
  if (source === "buy") return 30 * 60_000;
  return 24 * HOUR;
}

/**
 * DEC-141: the window rule declutter_start_checkout puts on its line list. A line not on the open order only counts while
 * now <= created_at + its hold + 10 min; a line already on the order always counts (Pay again reaches the same page).
 * Pure, so vitest proves it: src/test/paidCheckoutLines.test.ts.
 */
export function insideStartWindow<T extends CartLineRule & { created_at: string; order_id?: string | null }>(
  lines: readonly T[], openOrderId: string, nowMs: number = Date.now(),
): T[] {
  return lines.filter((l) => l.order_id === openOrderId
    || nowMs <= Date.parse(l.created_at) + holdLengthMs(l.price_cents, l.source) + 10 * 60_000);
}
