/**
 * DEC-183 (Declutter deep audit 12-03): the paid order cards drew before their handover rows answered, so the lines and
 * buttons those rows drive flipped after paint: a porch seller first saw "Next: Put it out and post the porch photo",
 * then "It's out. Waiting on the buyer", and the buyer's "I got it" popped in late and moved the card's content.
 *
 * PaidOrdersSection now asks for every card's handover row itself, under the cards' own key, and keeps the cards'
 * bones up until they have answered. All the rows are asked in one tick, so fetchMyHandover sends them as ONE
 * declutter_my_order_cards call (orderCards.ts); each OrderCard then finds its row already there.
 * Which orders are asked is OrderCard's own rule (handoverRowWanted): a paid order, and a seller's handed-over order
 * that has a payout (its payout day reads confirmed_at).
 */
import { useQueries } from "@tanstack/react-query";
import { fetchMyHandover, type MyPayout } from "@/lib/declutter/handover";
import type { PaidOrder } from "./paidOrders";

/**
 * OrderCard's rule for reading the handover row (F156: declutter_my_handover answers paid and handed-over orders only).
 * F360b: a seller's handed-over card reads it too, for the payout day (24 hours after confirmed_at).
 */
export function handoverRowWanted(order: Pick<PaidOrder, "status" | "side">, payout: MyPayout | null): boolean {
  return order.status === "paid" || (order.status === "handed_over" && order.side === "seller" && !!payout);
}

/** True while any shown card's handover row is still on its first read (a failed read lets the cards through). */
export function usePaidHandoverRowsWait(orders: PaidOrder[], payouts: MyPayout[] | undefined): boolean {
  const ids = orders
    .filter((o) => handoverRowWanted(o, (payouts ?? []).find((p) => p.order_id === o.orderId) ?? null))
    .map((o) => o.orderId);
  const rows = useQueries({
    queries: ids.map((id) => ({ queryKey: ["declutter", "handover", id], queryFn: () => fetchMyHandover(id) })),
  });
  return rows.some((q) => q.isPending && q.fetchStatus === "fetching");
}
