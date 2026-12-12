/**
 * The Declutter reviews on a member's profile (deep audit 2026-10-28 #61): the reviews others left them after a
 * Declutter sale, read through declutter_visible_reviews (the blind rule and the seed switch are applied
 * server-side; no order id and no reviewer). Their listings already show on the profile (SellingNowRow, board 40).
 * "N sold" comes from declutter_seller_sold_count (20261028202132): one number, the seller's handed-over items
 * priced above $0; no buyers, amounts or dates. Owner 12-10 (20261210211744): it counts the items marked "Sold
 * elsewhere" too, and declutter_seller_sold_items lists the same items for the profile's "Sold" grid.
 */
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { rpcData } from "@/lib/declutter/api";
import { rpcErrorMessage } from "./profileErrors";

export interface ProfileReview {
  id: string;
  /** Who wrote it: "buyer" = a buyer about this member as a seller; "seller" = a seller about them as a buyer. */
  reviewer_side: "buyer" | "seller";
  stars: number;
  comment: string | null;
  created_at: string;
  tags: string[] | null;
  /** DEC-509: the viewer wrote this review (declutter_visible_reviews, 20261212010000). */
  mine?: boolean;
  /** FTUD-281: the reviewee's one public reply (declutter_reply_to_review), null when none. */
  response_text?: string | null;
}

/** The Declutter reviews about this member that the viewer may see now, newest first. */
export async function fetchProfileReviews(userId: string): Promise<ProfileReview[]> {
  return ((unwrap(await supabase.rpc("declutter_visible_reviews", { p_user_id: userId })) ?? []) as unknown) as ProfileReview[];
}

/** One sold item on a profile: only what the listing already showed a stranger. Never a buyer, order or amount paid. */
export interface SoldItem {
  item_id: string;
  title: string | null;
  /** The listed price (not what the buyer paid); null for a sale whose listing is gone and had none. */
  price_cents: number | null;
  sold_at: string | null;
  /** The listing's first photo, or null (an item marked sold elsewhere loses its photos then). */
  cover_path: string | null;
}

/** The profile grid's first page: twelve; "See all" asks for up to SOLD_ITEMS_ALL. */
export const SOLD_ITEMS_FIRST = 12;
export const SOLD_ITEMS_ALL = 200;

/**
 * The seller's sold items, newest first (Declutter sales and items marked sold elsewhere), at most `limit`. Null until
 * the read is deployed (PGRST202 naming it): the grid then simply does not show.
 */
export async function fetchSellerSoldItems(sellerId: string, limit: number = SOLD_ITEMS_FIRST): Promise<SoldItem[] | null> {
  const res = await supabase.rpc("declutter_seller_sold_items", { p_seller_id: sellerId, p_limit: limit });
  if (res.error && isMissingRpcNamed(res.error, "declutter_seller_sold_items")) return null;
  return ((rpcData(res, (e) => rpcErrorMessage("declutter_seller_sold_items", e)) ?? []) as unknown) as SoldItem[];
}

/**
 * How many items the seller has sold and handed over on Declutter (above $0). Null until the read is deployed
 * (PGRST202 naming it): the line then simply does not show.
 */
export async function fetchSellerSoldCount(sellerId: string): Promise<number | null> {
  const res = await supabase.rpc("declutter_seller_sold_count", { p_seller_id: sellerId });
  if (res.error && isMissingRpcNamed(res.error, "declutter_seller_sold_count")) return null;
  const v = rpcData(res, (e) => rpcErrorMessage("declutter_seller_sold_count", e)) as unknown as number | null;
  return typeof v === "number" && v > 0 ? v : 0;
}

/** Average stars (one decimal) and count, or null with none. */
export function reviewSummary(reviews: readonly ProfileReview[]): { avg: number; count: number } | null {
  if (reviews.length === 0) return null;
  const sum = reviews.reduce((a, r) => a + r.stars, 0);
  return { avg: Math.round((sum / reviews.length) * 10) / 10, count: reviews.length };
}
