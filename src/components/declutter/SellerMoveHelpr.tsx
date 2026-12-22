import { useQuery } from "@tanstack/react-query";
import "@/lib/i18n/enDeclSell";
import { useFeature } from "@/hooks/useFeature";
import { supabase } from "@/integrations/supabase/client";
import { t, useLanguage } from "@/lib/i18n/language";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { unwrap } from "@/lib/supabaseResult";

/** Before 20261221205003 is deployed (PGRST202) the card says nothing, as it did. */
async function fetchMoveHelprBooked(orderId: string): Promise<boolean> {
  const res = await supabase.rpc("declutter_order_move_helpr_booked", { p_order_id: orderId });
  if (isMissingRpcNamed(res.error, "declutter_order_move_helpr_booked")) return false;
  return unwrap(res) === true;
}

/**
 * FTU-0986: the seller's card says a Helpr, not the buyer, is coming for the item. DEC-520's one notice can be missed.
 * A failed read draws nothing: the notice already said it, and the pickup itself is unchanged.
 */
export function SellerMoveHelpr({ orderId }: { orderId: string }) {
  useLanguage();
  const on = useFeature("declutter");
  const { data } = useQuery({ queryKey: ["declutter", "move-helpr", orderId], queryFn: () => fetchMoveHelprBooked(orderId), enabled: on });
  return data ? <p className="text-ds-13 font-semibold text-[hsl(var(--sage-ink))]" role="status" data-move-helpr="">{t("dho.moveHelpr")}</p> : null;
}
