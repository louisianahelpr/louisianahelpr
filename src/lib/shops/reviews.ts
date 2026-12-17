/**
 * Shop reviews and the shop's own rating (Shops H9, migration 20261105230819_shops_reviews_and_rating). Either side of a
 * handed-over order reviews once; reviews stay hidden until both sides reviewed or 14 days after the handover; the
 * shop's rating is its buyers' public reviews only, shown at 3 or more. The server is the protection: nobody reads the
 * table directly, and no person id comes back.
 */
import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { rpcErrorMessage } from "./rpcErrorCopy";
import type { ReportedReview } from "@/lib/declutter/api";
import { loadAdminRpcErrorCopy } from "@/lib/lifecycleErrors";
import { isMissingRpcNamed } from "@/lib/missingRpc";

function rpcData<T>(result: { data: T; error: { message: string } | null }, words: (e: unknown) => string | null): T {
  if (!result.error) return result.data;
  try {
    unwrap(result);
  } catch (thrown) {
    const e = thrown as Error & { userMessage?: string };
    const msg = words(thrown);
    if (msg && Object.isExtensible(e)) e.userMessage = msg;
    throw e;
  }
  return result.data;
}

export interface ShopReview {
  id: string;
  stars: number;
  comment: string | null;
  created_at: string;
  /** S052: "First L." (member_display_name), "A neighbor" for a blocked, banned, deleted or test reviewer. */
  reviewer_name?: string;
  /** SHO-430 (20261204071406): true on the caller's own review (never an id); absent until deployed. */
  mine?: boolean;
}

export interface ShopReviews {
  /** The average, only at 3 or more public reviews; null below that. */
  rating: number | null;
  review_count: number;
  reviews: ShopReview[];
}

export interface MyOrderReview {
  side: "buyer" | "shop";
  can_review: boolean;
  /** SHO-436 (20261204071406): public = it shows now; shows_on = the Chicago day it shows on its own. Absent until deployed. */
  mine: { stars: number; comment: string | null; created_at: string; public?: boolean; shows_on?: string } | null;
}

export const shopReviewsKey = (shopId: string) => ["shops", "reviews", shopId] as const;
export const myOrderReviewKey = (orderId: string) => ["shops", "my-order-review", orderId] as const;

/** The newest 100 public reviews; with `before` (the last review held), the 100 after it (SHO-432). */
export const SHOP_REVIEWS_PAGE = 100;
export async function fetchShopReviews(shopId: string, before?: { created_at: string; id: string }): Promise<ShopReviews> {
  const args = before ? { p_shop_id: shopId, p_before_at: before.created_at, p_before_id: before.id } : { p_shop_id: shopId };
  return rpcData(await supabase.rpc("shops_shop_reviews", args as never),
    (e) => rpcErrorMessage("shops_shop_reviews", e)) as unknown as ShopReviews;
}

export async function fetchMyOrderReview(orderId: string): Promise<MyOrderReview> {
  return rpcData(await supabase.rpc("shops_my_order_review", { p_order_id: orderId }),
    (e) => rpcErrorMessage("shops_my_order_review", e)) as unknown as MyOrderReview;
}

/** SHO-415 (20261206172427): a shop's review of the signed-in member as its buyer, once public (You > Reviews about you). */
export interface ShopReviewAboutMe {
  id: string;
  stars: number;
  comment: string | null;
  created_at: string;
  shop_name: string;
}

export async function fetchShopReviewsAboutMe(): Promise<ShopReviewAboutMe[]> {
  const res = await supabase.rpc("shops_reviews_about_me");
  // Before 20261206172427 is deployed the RPC does not exist yet: nothing to show, never an error.
  if (isMissingRpcNamed(res.error, "shops_reviews_about_me")) return [];
  return (rpcData(res, (e) => rpcErrorMessage("shops_reviews_about_me", e)) ?? []) as unknown as ShopReviewAboutMe[];
}

/** One review of a handed-over order. A comment with contact details is refused by the server (its words are shown). */
export async function leaveShopReview(orderId: string, stars: number, comment: string | null): Promise<string> {
  return rpcData(await supabase.rpc("shops_leave_review", { p_order_id: orderId, p_stars: stars, p_comment: comment ?? "" }),
    (e) => rpcErrorMessage("shops_leave_review", e)) as string;
}

/** Q1948 (L46): the Shops reviews behind shop review reports, read as admin (members can't read the table). Same row
 * shape as Declutter's (ReportedReview), so the reports queue hydrates both the same way. */
export async function fetchReportedShopReviews(reviewIds: string[]): Promise<ReportedReview[]> {
  if (!reviewIds.length) return [];
  const res = await supabase.rpc("shops_admin_reported_reviews", { p_review_ids: reviewIds });
  const admin = res.error ? await loadAdminRpcErrorCopy() : null;
  return (rpcData(res, (e) => admin?.rpcErrorMessage("shops_admin_reported_reviews", e) ?? null) ?? []) as ReportedReview[];
}

/** Q1948: an admin removes a reported Shops review (members stop seeing it; it leaves the shop's rating); the report resolves. */
export async function removeReportedShopReview(reviewId: string, reportId: string, note = ""): Promise<string> {
  const res = await supabase.rpc("shops_admin_remove_review", { p_review_id: reviewId, p_note: note, p_report_id: reportId });
  const admin = res.error ? await loadAdminRpcErrorCopy() : null;
  return rpcData(res, (e) => admin?.rpcErrorMessage("shops_admin_remove_review", e) ?? null) as string;
}
