/**
 * SHO-106 (Shops deep audit 12-03): the Shop tab's settings pickers (cancel rule, ready-tap cancel, custom orders,
 * handover, delivery) each read their own column of public.shops, five selects in a row after the dashboard's gate.
 * The dashboard now reads them in ONE select as soon as the shop's id is known, and seeds each picker's own cache key
 * with the same reading each picker's fetch makes (the shared *Of parsers), so within the 60 s staleTime the pickers
 * paint from it with no read of their own. A picker that mounts first still reads for itself; its saves still
 * invalidate only its own key.
 */
import type { QueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { cancelPolicyOf, customOrdersOf, readyTapCancelOf } from "./orders";
import { handoverModeOf } from "./handover";
import { deliveryOfferOf } from "./delivery";

export const SHOP_SETTINGS_COLUMNS =
  "cancel_policy, ready_tap_cancel, custom_orders, handover_mode, delivers, delivery_fee_cents, delivery_radius_miles, helpr_delivery";

/** One read of every setting, seeding the pickers' own keys. A failed read seeds nothing (each picker then reads). */
export async function prefetchShopSettings(qc: QueryClient, shopId: string): Promise<void> {
  let row: unknown;
  try {
    row = unwrap(await supabase.from("shops").select(SHOP_SETTINGS_COLUMNS).eq("id", shopId).maybeSingle());
  } catch (err) {
    console.warn("[shops] the settings read did not run; each setting reads on its own", err instanceof Error ? err.name : "unknown");
    return;
  }
  const seed = <T,>(key: string, value: T) => {
    // Never over a value a picker already holds (it may have just saved).
    if (qc.getQueryData(["shops", key, shopId]) === undefined) qc.setQueryData(["shops", key, shopId], value);
  };
  seed("cancel-policy", cancelPolicyOf(row));
  seed("ready-tap-cancel", readyTapCancelOf(row));
  seed("custom-orders", customOrdersOf(row));
  seed("handover-mode", handoverModeOf(row));
  // SHO-093: with Helpr delivery on, the picker reads its own offer, which adds whether the shop is ready for it.
  const delivery = deliveryOfferOf(row);
  if (!delivery.helpr_delivery) seed("delivery-offer", delivery);
}
