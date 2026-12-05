/**
 * DEC-518 review (20261203171627): the seller's ended listings that "Put back on sale" works for (no haul-away holds
 * them, not ended by the fourth round; the server decides), item id -> photo count. Its own module so the Selling tab
 * and the item page take only this read. Empty until that migration is live (PGRST202).
 */
import { supabase } from "@/integrations/supabase/client";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { rpcData } from "./api";

export async function fetchMyEndedPutBack(): Promise<Map<string, number>> {
  const res = await supabase.rpc("declutter_my_ended_put_back");
  if (res.error && isMissingRpcNamed(res.error, "declutter_my_ended_put_back")) return new Map();
  // It raises no designed refusal (a read of her own rows), so there are no words to map; the generic error stands.
  const rows = rpcData(res, () => null) as { item_id: string; photo_count: number }[] | null;
  return new Map((rows ?? []).map((r) => [r.item_id, r.photo_count]));
}
