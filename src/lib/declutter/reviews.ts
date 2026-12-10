/**
 * Board 163: who a Declutter review is about. Both sides of an order may read
 * its row (policy "declutter orders: the two sides read"), so the other
 * person's id comes from the order itself; their name then comes from the
 * public profile read the seller card uses (fetchSellerCard). Never the
 * address: that read is only the two ids.
 */
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { orderCardPart } from "@/lib/declutter/orderCards";
import { isMissingRpcNamed } from "@/lib/missingRpc";

/** The other person on the order, or null when the order is not readable (or their account is gone). */
export async function fetchOrderOtherPerson(orderId: string, myId: string): Promise<string | null> {
  // One batched read for every order card asked in the same tick (orderCards); the order row alone when it has no answer.
  return orderCardPart(orderId, "other", () => fetchOrderOtherPersonAlone(orderId, myId));
}

async function fetchOrderOtherPersonAlone(orderId: string, myId: string): Promise<string | null> {
  const row = unwrap(
    await supabase.from("declutter_orders").select("buyer_id, seller_id").eq("id", orderId).maybeSingle(),
  ) as { buyer_id: string | null; seller_id: string | null } | null;
  if (!row) return null;
  if (row.buyer_id === myId) return row.seller_id ?? null;
  if (row.seller_id === myId) return row.buyer_id ?? null;
  return null;
}

/**
 * DEC-172 (fix queue 12-03 Q4-18): the other party's first name as the order's card may show it
 * (declutter_order_other_first_name, 20261208010200). `{ first: null }` when it must not be shown: either side blocked
 * the other, one of them is banned, or their account is gone. Null (not an object) before the read is on the server
 * (PGRST202): the card then names them as before. A failed read throws.
 */
export async function fetchOrderOtherFirstName(orderId: string): Promise<{ first: string | null } | null> {
  const res = await supabase.rpc("declutter_order_other_first_name", { p_order_id: orderId });
  if (res.error && isMissingRpcNamed(res.error, "declutter_order_other_first_name")) return null;
  const name = unwrap(res);
  return { first: typeof name === "string" && name.trim() !== "" ? name.trim() : null };
}
