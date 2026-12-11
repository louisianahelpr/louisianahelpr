/**
 * The paid orders DeclutterHandoverViews shows, and the small helpers its panels share (split out of
 * DeclutterHandoverViews.tsx, componentSizeRatchet, batch 1030e). Pure: no React.
 */
import type { QueryClient } from "@tanstack/react-query";
import type { CartLine } from "@/lib/declutter/api";
import { orderWhen } from "@/lib/declutter/timeLeft";

/** One paid order as the cart lists it (its lines share order_id). */
export interface PaidOrder {
  orderId: string;
  side: "buyer" | "seller";
  handover: string | null;
  status: string | null;
  lines: CartLine[];
  /** Slice 5: the Helpr task of a delivery order. */
  deliveryTaskId: string | null;
}

/** Lead 11-08: an order from a trade (its $0 line's source is "swap", trades 20261108195151), worded as a trade. */
export function isTradeOrder(order: Pick<PaidOrder, "lines">): boolean {
  return order.lines.some((l) => l.source === "swap");
}

/** FTU-1782: a free claim (every line $0, not a trade) has a giver and a claimer, never a buyer or a seller. */
export function isFreeClaim(order: Pick<PaidOrder, "lines">): boolean {
  return order.lines.length > 0 && !isTradeOrder(order) && order.lines.every((l) => l.price_cents === 0);
}

/**
 * DEC-195 (owner 12-11): no Helpr took this order's delivery, so it became a pickup or (the seller only meets up) a
 * meetup. The line keeps its delivery_cents after the fallback, and no other pickup or meetup has any.
 */
export function noHelprFallback(order: { handover: string | null; lines: Partial<Pick<CartLine, "delivery_cents">>[] }): boolean {
  return (order.handover === "pickup_home" || order.handover === "meetup") && order.lines.some((l) => (l.delivery_cents ?? 0) > 0);
}

/** The meetup one: no spot on the order, so the place and time are agreed in the order chat. */
export const meetsFromChat = (order: Parameters<typeof noHelprFallback>[0]): boolean => order.handover === "meetup" && noHelprFallback(order);

/** Group the cart's paid lines into orders. */
export function paidOrdersFromCart(cart: CartLine[]): PaidOrder[] {
  const byOrder = new Map<string, PaidOrder>();
  for (const l of cart) {
    if (l.status !== "paid" || !l.order_id) continue;
    const o = byOrder.get(l.order_id) ?? {
      orderId: l.order_id, side: l.my_side, handover: l.handover, status: l.order_status, lines: [], deliveryTaskId: l.delivery_task_id ?? null,
    };
    o.lines.push(l);
    byOrder.set(l.order_id, o);
  }
  return [...byOrder.values()];
}

/** Handed over after the live sales, refunded last; anything else (paid, still to hand over) first. */
const SALE_RANK: Readonly<Record<string, number>> = { handed_over: 1, refunded: 2 };

/**
 * NIGHT-SELL-soldstates-2: Selling's "Hand over" listed paid-out, refunded and still-to-hand-over sales mixed, in cart
 * order. The sales still to hand over come first, then the handed-over ones, then the refunded; cart order inside each.
 */
export function liveSalesFirst<T extends Pick<PaidOrder, "status">>(orders: readonly T[]): T[] {
  return orders.map((o, i) => ({ o, i, r: SALE_RANK[o.status ?? ""] ?? 0 })).sort((a, b) => a.r - b.r || a.i - b.i).map((x) => x.o);
}

/** Area 05 #15 (design audit 11-18): the order cards' one date style, "Thu, Nov 19, 3:00 PM" in Central (orderWhen). */
export const when = (iso: string) => orderWhen(iso);

/** `<input type="datetime-local">` value -> ISO (the device's own time zone). */
export function localInputToIso(v: string): string | null {
  if (!v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/**
 * DEC-240 (deep audit 12-03): after a problem report or "Ask Louisiana Helpr to decide", the order's own problem read
 * (both sides, "Take back my report"), its refund request and Home's refund to-dos change too. The global staleTime is
 * 60 s, so without this the card kept the old refund words and no sides box until it remounted.
 */
export function invalidateProblemReads(qc: QueryClient, orderId: string) {
  void qc.invalidateQueries({ queryKey: ["declutter", "problem", orderId] });
  void qc.invalidateQueries({ queryKey: ["declutter", "problems"] });
  void qc.invalidateQueries({ queryKey: ["declutter", "refund-request", orderId] });
  void qc.invalidateQueries({ queryKey: ["declutter", "my-refund-todos"] });
}

export function invalidate(qc: QueryClient, orderId: string) {
  void qc.invalidateQueries({ queryKey: ["declutter", "my-cart"] });
  void qc.invalidateQueries({ queryKey: ["declutter", "bookings"] });
  void qc.invalidateQueries({ queryKey: ["declutter", "handover", orderId] });
  void qc.invalidateQueries({ queryKey: ["declutter", "payouts"] });
  void qc.invalidateQueries({ queryKey: ["declutter", "problems"] });
  // A booking or move changes the order's chosen time (pickup_slot_start / _end, 20261102005411) the cards read.
  void qc.invalidateQueries({ queryKey: ["declutter", "order-pickup-times"] });
}
