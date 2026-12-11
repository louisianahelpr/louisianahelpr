/**
 * The Buying tracker's pure reads of the cart and the handover row (split out of BuyingOrders.tsx, a god component,
 * on 2026-12-03 so it could shrink). BuyingOrders re-exports finishesByItself for its existing readers.
 */
import type { CartLine } from "@/lib/declutter/api";
import { openCheckouts as countCheckouts } from "@/lib/declutter/tabs";
export { meetsFromChat } from "./paidOrders";

/** The buyer's paid orders in cart order (the same order, and so the same bookings key, as PaidOrdersSection). */
export function buyerPaidOrders(cart: CartLine[]) {
  const by = new Map<string, { orderId: string; handover: string | null; status: string | null; lines: CartLine[]; taskId: string | null }>();
  for (const l of cart) {
    if (l.my_side !== "buyer" || l.status !== "paid" || !l.order_id) continue;
    const o = by.get(l.order_id) ?? { orderId: l.order_id, handover: l.handover, status: l.order_status, lines: [], taskId: l.delivery_task_id ?? null };
    o.lines.push(l);
    by.set(l.order_id, o);
  }
  return [...by.values()];
}

/** A checkout still waiting in the cart (CartView's own rule: inside its hold). DEC-130: the one count tabs.ts keeps. */
export function openCheckouts(cart: CartLine[], now: number): number {
  return countCheckouts(cart, now).size;
}

/**
 * Cart lines that ended in the last 30 days (the cart's own window): the checkout ran out or the seller called it off
 * before paying, OR an order closed after it was paid or claimed (declutter_close_paid_order: a no-show, a problem
 * decided, a seller backing out sets its lines to missed / cancelled_by_seller and the order to refunded).
 */
export function endedLines(cart: CartLine[]): CartLine[] {
  return cart.filter((l) => l.my_side === "buyer" && (l.status === "missed" || l.status === "cancelled_by_seller"));
}

/** The instant a Louisiana calendar day ("2026-12-04") ends: midnight Central at the start of the next day. */
function centralDayEnd(day: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return null;
  for (const offset of [6, 5]) {
    const at = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + 1, offset);
    const hour = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hour: "numeric", hourCycle: "h23" }).format(new Date(at));
    if (Number(hour) === 0) return at;
  }
  return null;
}

/**
 * DEC-165: when a paid pickup finishes by itself (declutter_handover_sweep, 20261117041858): 24 hours after the later of
 * the pickup time (declutter_pickup_anchor: a porch day's end, else the booked start) and the seller's tap (door,
 * meetup: seller_confirmed_at) or porch photo (set_out_at). Null when the sweep would not finish it on its own yet.
 */
export function finishesByItself(handover: string | null, slotStart: string | null, pickupDay: string | null,
  row: { set_out_at?: string | null; seller_confirmed_at?: string | null; confirmed_at?: string | null } | null | undefined): string | null {
  if (!row || row.confirmed_at || !slotStart) return null;
  const mark = handover === "porch" ? row.set_out_at : handover === "pickup_home" || handover === "meetup" ? row.seller_confirmed_at : null;
  if (!mark) return null;
  const anchor = pickupDay ? centralDayEnd(pickupDay) : Date.parse(slotStart);
  const markMs = Date.parse(mark);
  if (anchor == null || Number.isNaN(anchor) || Number.isNaN(markMs)) return null;
  return new Date(Math.max(anchor, markMs) + 24 * 3_600_000).toISOString();
}
