/**
 * Vinted vs Declutter part 2 #17 (owner 12-12): the seller sees the buyer's town at the top of the order chat ("Buyer
 * is in Lafayette"). Town only, never the address: declutter_order_buyer_town (20261212054844) answers the order's
 * seller alone, on a paid order, and only a place with no digit in it. Nothing while loading, on a failed read, before
 * the read is deployed, or when there is no town.
 */
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { unwrap } from "@/lib/supabaseResult";
import { t as tr } from "@/lib/i18n/language";
import "@/lib/i18n/enChatParts";

export async function fetchOrderBuyerTown(orderId: string): Promise<string | null> {
  const res = await supabase.rpc("declutter_order_buyer_town", { p_order_id: orderId });
  if (res.error && isMissingRpcNamed(res.error, "declutter_order_buyer_town")) return null;
  const town = unwrap(res);
  return typeof town === "string" && town.trim() !== "" ? town.trim() : null;
}

export function OrderTalkBuyerTown({ orderId }: { orderId: string }) {
  const town = useQuery({ queryKey: ["declutter", "order-buyer-town", orderId], queryFn: () => fetchOrderBuyerTown(orderId), staleTime: 10 * 60_000 });
  if (!town.data) return null;
  return <p className="text-ds-13 text-muted-foreground" data-order-talk-buyer-town="">{tr("cp.ot.buyerTown", { town: town.data })}</p>;
}
