/**
 * LEAD-DELIVER-OFF-ALL (owner 2026-10-31): unticking "I'll deliver" in Declutter settings also stops delivery on the
 * seller's live listings (declutter_stop_my_seller_delivery, 20261031180550). Open orders keep the way they chose.
 * The same call takes it off the saved default too (one transaction, 20261031183416), so the card calls it before saving the rest.
 * Returns how many listings changed, or null while the function is not deployed yet.
 *
 * FTUD-28 (12-11): a listing whose ONLY way was "I'll deliver" was quietly turned into porch pickup at home. Before Save
 * the card now lists those listings (fetchDeliveryOnlyListings) and the seller picks what they become: porch pickup,
 * a safe meeting spot (declutter_stop_my_seller_delivery_to, 20261212030000), or taken down (the app's own withdraw,
 * before the stop, so the stop finds them gone).
 */
import { supabase } from "@/integrations/supabase/client";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { rpcErrorMessage } from "@/lib/lifecycleErrors";
import { unwrap } from "@/lib/supabaseResult";
import { rpcData, withdrawItem } from "@/lib/declutter/api";
import "@/lib/i18n/enListingParts";
import { t } from "@/lib/i18n/language";

export async function stopMySellerDelivery(): Promise<number | null> {
  const r = await supabase.rpc("declutter_stop_my_seller_delivery");
  if (r.error && isMissingRpcNamed(r.error, "declutter_stop_my_seller_delivery")) return null;
  return Number(rpcData(r, (e) => rpcErrorMessage("declutter_stop_my_seller_delivery", e)) ?? 0);
}

/** What a delivery-only listing becomes when "I'll deliver" goes off (FTUD-28). */
export type DeliverOffChoice = "porch" | "meetup" | "take_down";

/** A live listing of the seller's whose only way is "I'll deliver": the stop would change how buyers get it. */
export type DeliveryOnlyListing = { id: string; title: string };

/** The rule the server applies (declutter_stop_my_seller_delivery): ways left once "I'll deliver" is removed. */
export function onlyDelivers(handovers: readonly string[] | null): boolean {
  return Array.isArray(handovers) && handovers.includes("seller_delivery") && handovers.every((w) => w === "seller_delivery");
}

export async function fetchDeliveryOnlyListings(userId: string): Promise<DeliveryOnlyListing[]> {
  const rows = unwrap(await supabase.from("declutter_items").select("id, title, handovers")
    .eq("seller_id", userId).eq("status", "live").contains("handovers", ["seller_delivery"]).order("created_at", { ascending: false })) as
    { id: string; title: string; handovers: string[] | null }[] | null;
  return (rows ?? []).filter((r) => onlyDelivers(r.handovers)).map((r) => ({ id: r.id, title: r.title }));
}

/**
 * Stop "I'll deliver" with the seller's choice for `affected`. Take down: each one is withdrawn first (a failure stops
 * here, before anything else changes), then the stop runs for the rest. Porch or meetup: the server picks that way for
 * every delivery-only listing in one transaction. Before 20261212030000 reaches prod (PGRST202) porch falls back to the
 * old stop (the same porch rule); meetup is refused rather than quietly made porch.
 */
export async function stopMySellerDeliveryAs(choice: DeliverOffChoice, affected: readonly DeliveryOnlyListing[]): Promise<number | null> {
  if (choice === "take_down") {
    for (const l of affected) await withdrawItem(l.id);
    const rest = await stopMySellerDelivery();
    return rest === null ? null : rest + affected.length;
  }
  const r = await supabase.rpc("declutter_stop_my_seller_delivery_to", { p_fallback: choice });
  if (r.error && isMissingRpcNamed(r.error, "declutter_stop_my_seller_delivery_to")) {
    if (choice === "porch") return stopMySellerDelivery();
    throw Object.assign(new Error("meetup_choice_not_deployed"), { userMessage: t("lp.ld.offMeetupSoon") });
  }
  return Number(rpcData(r, (e) => rpcErrorMessage("declutter_stop_my_seller_delivery_to", e)) ?? 0);
}
