/**
 * Has this seller ever confirmed the four sales-tax statements? (TICK-1, owner 2026-12-11: "Every listing should not
 * need to tick a box that's too much".) Read from the server's own records (declutter_tax_attestations, one row per
 * item, which the seller may read for themselves), never from this device, so a seller who listed on their phone is
 * not asked again on a computer. Only the box goes away: attestItem still records all four for every item.
 */
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";

export const sellerAttestedKey = (userId: string | undefined) => ["declutter", "seller-attested", userId] as const;

export async function fetchSellerAttested(userId: string): Promise<boolean> {
  const rows = unwrap(await supabase.from("declutter_tax_attestations").select("item_id").eq("seller_id", userId).limit(1));
  return (rows ?? []).length > 0;
}
