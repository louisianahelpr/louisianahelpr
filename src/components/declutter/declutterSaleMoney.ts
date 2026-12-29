import type { CartLine } from "@/lib/declutter/api";
import type { MyPayout } from "@/lib/declutter/payoutReads";

/** One paid sale not handed over yet: `cents` is what its handover pays before any share or debt (items + delivery). */
export type SaleBeforeHandover = { orderId: string; cents: number; itemsCents: number; count: number };

/**
 * FTU-1772 / DEC-289: the sales in that money not handed over yet (a paid order, no payout row): the Money page lists
 * a sale only once its payout row is written at the handover, so the prompt says how much of its total waits on one.
 * DEC-289 review: `cents` is the sale card's preHandoverSellerCents, items + the seller's delivery pay
 * (declutter_complete_handover's v_rate: o.delivery_cents on a seller_delivery order, once per order), so the card,
 * the prompt and You › Money say one figure. `itemsCents` is the items alone (a manager's share is over the items).
 * `openProblems`: the order ids with an open problem, whose money is held (openProblemOrders.ts), are left out.
 * Oldest first (the earliest checkout_by of its lines): the order a fee debt is taken from first (preHandoverDebtByOrder).
 */
export function declutterSalesBeforeHandover(cart: CartLine[], payouts: MyPayout[], openProblems: readonly string[]): SaleBeforeHandover[] {
  const hasRow = new Set(payouts.map((p) => p.order_id));
  const byOrder = new Map<string, SaleBeforeHandover & { since: number }>();
  for (const l of cart) {
    if (l.my_side !== "seller" || l.status !== "paid" || l.order_status !== "paid" || !l.order_id || hasRow.has(l.order_id) || openProblems.includes(l.order_id)) continue;
    if (l.price_cents <= 0) continue;
    const at = Date.parse(l.checkout_by);
    let s = byOrder.get(l.order_id);
    if (!s) {
      const delivery = l.handover === "seller_delivery" ? Math.max(0, l.delivery_cents ?? 0) : 0;
      s = { orderId: l.order_id, cents: delivery, itemsCents: 0, count: 0, since: Number.isNaN(at) ? Infinity : at };
      byOrder.set(l.order_id, s);
    }
    s.cents += l.price_cents;
    s.itemsCents += l.price_cents;
    s.count += 1;
    if (at < s.since) s.since = at;
  }
  return [...byOrder.values()].sort((a, b) => (a.since === b.since ? 0 : a.since < b.since ? -1 : 1))
    .map((s) => ({ orderId: s.orderId, cents: s.cents, itemsCents: s.itemsCents, count: s.count }));
}

/**
 * DEC-289 review: declutter_consume_fee_debt takes an open debt once, at the first handover, capped at what that
 * payout has left after the manager's share; whatever is left over comes off the next one. So the cards split the debt
 * the same way, oldest sale first, and their "You get" figures add up to the prompt's (declutterPromptAmounts). Sales
 * that take nothing are left out of the map.
 */
export function preHandoverDebtByOrder(before: SaleBeforeHandover[], shareOf: (s: SaleBeforeHandover) => number, debtCents: number): Map<string, number> {
  const taken = new Map<string, number>();
  let left = Math.max(0, debtCents);
  for (const s of before) {
    if (left <= 0) break;
    const room = Math.max(0, s.cents - Math.min(s.cents, Math.max(0, shareOf(s))));
    const take = Math.min(left, room);
    if (take > 0) taken.set(s.orderId, take);
    left -= take;
  }
  return taken;
}

/**
 * DEC-289: what the handover will really pay for the sales not handed over yet: the price (and the seller's delivery
 * pay) less the manager's share (declutter_complete_handover's v_share) and less an open card-fee debt
 * (declutter_consume_fee_debt), capped at what is left. Payout rows already carry both, so only the pre-handover part
 * changes. FTU-1772: `ready` is what the Money page lists as "Not sent yet" (declutterMoneyWaiting counts a sale with
 * no row at its items, so those come off at `itemsCents`); `later` is what comes after the handovers.
 */
export function declutterPromptAmounts(waitingCents: number, before: { cents: number; itemsCents: number }[], shareCents: number, debtCents: number): { total: number; ready: number; later: number } {
  const laterGross = before.reduce((n, s) => n + s.cents, 0);
  const laterItems = before.reduce((n, s) => n + s.itemsCents, 0);
  const afterShare = Math.max(0, laterGross - Math.max(0, shareCents));
  const later = afterShare - Math.min(Math.max(0, debtCents), afterShare);
  const ready = Math.max(0, waitingCents - laterItems);
  return { total: ready + later, ready, later };
}
