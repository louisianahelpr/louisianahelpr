/** DBU-01: the member's finished Declutter orders older than 30 days (declutter_my_cart, p_older). Read only when asked for. */
import { supabase } from "@/integrations/supabase/client";
import { rpcData, type CartLine } from "@/lib/declutter/api";
import { rpcErrorMessage } from "@/lib/lifecycleErrors";

export async function fetchMyOlderOrders(): Promise<CartLine[]> {
  // The web app can be live a few minutes before the database has the argument. That fails like any other read, so the list
  // offers Try again; it never says there are no older orders.
  const res = await supabase.rpc("declutter_my_cart", { p_older: true });
  return (rpcData(res, (e) => rpcErrorMessage("declutter_my_cart", e)) ?? []) as CartLine[];
}
