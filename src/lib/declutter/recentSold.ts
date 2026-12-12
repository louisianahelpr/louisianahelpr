/**
 * VD-3 (owner 12-11, Vinted vs Declutter item 3): up to 3 recent Declutter sales of the same category and condition
 * near the seller, each with its sold price, shown under the sell form's price beside the fair-price range. Its own
 * module, imported only by DeclutterRecentSold.tsx (the sell forms), so the item page never loads it.
 * The RPC (declutter_recent_sold) answers only public sold data: the title and the price, never a name.
 */
import { supabase } from "@/integrations/supabase/client";
import { rpcErrorMessage } from "@/lib/lifecycleErrors";
import { rpcData } from "@/lib/declutter/api";

export interface RecentSold {
  title: string;
  price_cents: number;
}

/** At most 3 rows, each with a title and a real price; anything else from the server is dropped, never shown. */
export function cleanRecentSold(rows: unknown): RecentSold[] {
  if (!Array.isArray(rows)) return [];
  return rows
    .filter((r): r is RecentSold => !!r && typeof (r as RecentSold).title === "string" && (r as RecentSold).title.trim().length > 0
      && Number.isInteger((r as RecentSold).price_cents) && (r as RecentSold).price_cents > 0)
    .slice(0, 3)
    .map((r) => ({ title: r.title.trim(), price_cents: r.price_cents }));
}

export async function fetchRecentSold(category: string, conditionStars: number, at: { lat: number; lng: number }): Promise<RecentSold[]> {
  const rows = rpcData(
    await supabase.rpc("declutter_recent_sold", {
      p_category: category,
      p_condition_stars: conditionStars,
      p_lat: at.lat,
      p_lng: at.lng,
    }),
    (e) => rpcErrorMessage("declutter_recent_sold", e),
  );
  return cleanRecentSold(rows);
}
