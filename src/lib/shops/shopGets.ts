/**
 * SHO-228: what the SHOP gets for an order, the one figure its own screens show: the items, plus the shop's own
 * delivery fee when the shop delivers (shop_complete_handover, 20261106180902). Never the buyer's total
 * (total_cents also holds the buyer's service fee, tax and a Helpr's delivery price). Pure, so Home's to-do chunk
 * and the order card share it without pulling in the orders API.
 */
export function shopGetsCents(o: { items_cents: number; fulfillment?: string | null; delivery_cents?: number | null }): number {
  return o.items_cents + (o.fulfillment === "shop_delivers" ? o.delivery_cents ?? 0 : 0);
}
