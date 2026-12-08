/**
 * DEC-174 (fix queue 12-03 Q4-18): what a seller still owes from an order that was refunded on their side (seller
 * no-show, backed out, seller out, not as described). declutter_record_refund books the card fee as the seller's debt
 * (declutter_seller_fee_debts, keyed by the refund) and declutter_consume_fee_debt takes it from the next payout. The
 * seller reads their own debts ("declutter fee debts: seller reads own") and both sides read the order's refunds
 * ("declutter refunds: the two sides read"), so this is two plain reads. Only what is still owed (remaining_cents > 0)
 * is returned: a debt already taken from a payout no longer "comes out of your next payout".
 */
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";

/** Order id -> cents still owed for it, for the seller's own refunded orders. Missing orders owe nothing. */
export async function fetchOrderFeeDebts(sellerId: string, orderIds: readonly string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!sellerId || orderIds.length === 0) return out;
  const refunds = (unwrap(await supabase.from("declutter_refunds").select("id, order_id").in("order_id", [...orderIds])) ?? []) as { id: string; order_id: string }[];
  if (refunds.length === 0) return out;
  const orderOf = new Map(refunds.map((r) => [r.id, r.order_id]));
  const debts = (unwrap(
    await supabase.from("declutter_seller_fee_debts").select("refund_id, remaining_cents").eq("seller_id", sellerId)
      .in("refund_id", [...orderOf.keys()]).gt("remaining_cents", 0),
  ) ?? []) as { refund_id: string | null; remaining_cents: number }[];
  for (const d of debts) {
    const order = d.refund_id ? orderOf.get(d.refund_id) : undefined;
    if (order) out.set(order, (out.get(order) ?? 0) + Number(d.remaining_cents));
  }
  return out;
}
