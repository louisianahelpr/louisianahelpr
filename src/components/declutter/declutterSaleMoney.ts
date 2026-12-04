import type { CartLine } from "@/lib/declutter/api";
import type { MyPayout } from "@/lib/declutter/payoutReads";

/**
 * FTU-1772 / DEC-289: the sales in that money not handed over yet (a paid order, no payout row): the Money page lists
 * a sale only once its payout row is written at the handover, so the prompt says how much of its total waits on one.
 */
export function declutterSalesBeforeHandover(cart: CartLine[], payouts: MyPayout[]): { orderId: string; cents: number; count: number }[] {
  const hasRow = new Set(payouts.map((p) => p.order_id));
  const byOrder = new Map<string, { orderId: string; cents: number; count: number }>();
  for (const l of cart) {
    if (l.my_side !== "seller" || l.status !== "paid" || l.order_status !== "paid" || !l.order_id || hasRow.has(l.order_id)) continue;
    if (l.price_cents <= 0) continue;
    const s = byOrder.get(l.order_id) ?? { orderId: l.order_id, cents: 0, count: 0 };
    s.cents += l.price_cents;
    s.count += 1;
    byOrder.set(l.order_id, s);
  }
  return [...byOrder.values()];
}

/**
 * DEC-289: what the handover will really pay for the sales not handed over yet: the price less the manager's share
 * (declutter_complete_handover's v_share) and less an open card-fee debt (declutter_consume_fee_debt), capped at what
 * is left. Payout rows already carry both, so only the pre-handover part changes. FTU-1772: `ready` is what the Money
 * page lists as "Not sent yet"; `later` is what comes after the handovers.
 */
export function declutterPromptAmounts(waitingCents: number, before: { cents: number }[], shareCents: number, debtCents: number): { total: number; ready: number; later: number } {
  const laterGross = before.reduce((n, s) => n + s.cents, 0);
  const afterShare = Math.max(0, laterGross - Math.max(0, shareCents));
  const later = afterShare - Math.min(Math.max(0, debtCents), afterShare);
  const ready = Math.max(0, waitingCents - laterGross);
  return { total: ready + later, ready, later };
}
