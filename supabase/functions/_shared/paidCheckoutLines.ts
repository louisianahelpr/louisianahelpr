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
