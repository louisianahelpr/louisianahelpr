/**
 * A pickup spot the map could not place (FTU-0850 / DEC-310, owner 2026-12-11; migration 20261211171158): the seller
 * posts with the street or town point, the server keeps it marked as rough, and the seller confirms the real spot from
 * home before the first pickup. Every rule is the server's; these are the calls a member makes.
 */
import { supabase } from "@/integrations/supabase/client";
import { rpcErrorMessage } from "@/lib/lifecycleErrors";
import { rpcData } from "@/lib/declutter/api";
import { isMissingRpcNamed } from "@/lib/missingRpc";

/** One address of the seller's still to confirm, and their paid sales the buyer comes there for. */
export interface UnconfirmedSpot { address: string; order_ids: string[] }

export const UNCONFIRMED_SPOTS_KEY = ["declutter", "unconfirmed-spots"] as const;

/** Marks a point as "the area, not the house". False only before the migration is on the server: then nothing is posted with it. */
export async function markRoughPickupPoint(lat: number, lng: number): Promise<boolean> {
  const r = await supabase.rpc("declutter_mark_rough_pickup_point", { p_lat: lat, p_lng: lng });
  if (r.error && isMissingRpcNamed(r.error, "declutter_mark_rough_pickup_point")) return false;
  rpcData(r, (e) => rpcErrorMessage("declutter_mark_rough_pickup_point", e));
  return true;
}

/**
 * "I'm at this address" while posting: keeps the point as one the seller set, so the buyer's Directions go to it. Before
 * the migration is on the server there is nothing to keep it in, and Directions search the address as they always did.
 */
export async function markSellerSetPoint(lat: number, lng: number): Promise<void> {
  const r = await supabase.rpc("declutter_mark_seller_set_point", { p_lat: lat, p_lng: lng });
  if (r.error && isMissingRpcNamed(r.error, "declutter_mark_seller_set_point")) return;
  rpcData(r, (e) => rpcErrorMessage("declutter_mark_seller_set_point", e));
}

/** The buyer's card: is the point this item's address came with one the seller set themselves (the map can't find the words)? */
export async function fetchSpotSetBySeller(itemId: string): Promise<boolean> {
  const r = await supabase.rpc("declutter_item_spot_set_by_seller", { p_item_id: itemId });
  if (r.error && isMissingRpcNamed(r.error, "declutter_item_spot_set_by_seller")) return false;
  return rpcData(r, (e) => rpcErrorMessage("declutter_item_spot_set_by_seller", e)) === true;
}

export async function fetchUnconfirmedSpots(): Promise<UnconfirmedSpot[]> {
  const r = await supabase.rpc("declutter_my_unconfirmed_spots");
  if (r.error && isMissingRpcNamed(r.error, "declutter_my_unconfirmed_spots")) return [];
  return (rpcData(r, (e) => rpcErrorMessage("declutter_my_unconfirmed_spots", e)) ?? []) as UnconfirmedSpot[];
}

/** The seller is at the address: this is the spot, for the saved place, its sales and its listings. */
export async function confirmPickupSpot(address: string, at: { lat: number; lng: number }): Promise<void> {
  const r = await supabase.rpc("declutter_confirm_pickup_spot", { p_address: address, p_lat: at.lat, p_lng: at.lng });
  rpcData(r, (e) => rpcErrorMessage("declutter_confirm_pickup_spot", e));
}
