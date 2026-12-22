/**
 * What every person card shows about a member: photo, name, join date and star rating. The Declutter seller card, the job
 * page's "Posted by" card and the job sheet's "Posted by" card all read these two (JOB-159), so one person never shows
 * two different ratings on two screens.
 */
import { supabase } from "@/integrations/supabase/client";
import { pickRequestedProfile, type SafeProfileIdRow } from "@/lib/safeProfiles";
import { unwrap } from "@/lib/supabaseResult";

/** One cache entry per person, whichever card asks first. */
export const personCardKey = (userId: string) => ["declutter", "seller-card", userId] as const;
export const personRatingKey = (userId: string) => ["declutter", "seller-stats", userId] as const;

/** The seller's shared star rating (the jobs' public aggregate, row 45). */
export async function fetchSellerRating(sellerId: string): Promise<{ avg: number; count: number } | null> {
  const rows = unwrap(await supabase.rpc("get_public_profile_stats", { p_user_ids: [sellerId] })) ?? [];
  const row = (rows as { user_id: string; avg_rating: number | null; review_count: number | null }[]).find((r) => r.user_id === sellerId);
  return row ? { avg: Number(row.avg_rating ?? 0), count: row.review_count ?? 0 } : null;
}

/** What the item page's seller card shows: public fields only (get_safe_profiles, granted to every member). */
export interface SellerCard {
  name: string | null;
  avatarUrl: string | null;
  joinedAt: string | null;
}

/**
 * The seller card's name, photo and join date. Re-matched by user_id
 * (pickRequestedProfile): get_safe_profiles also answers profile ids, so a
 * row for a different person is never shown as this seller.
 */
export async function fetchSellerCard(sellerId: string): Promise<SellerCard | null> {
  const rows = (unwrap(await supabase.rpc("get_safe_profiles", { user_ids: [sellerId] })) ?? []) as SafeProfileIdRow[];
  const row = pickRequestedProfile(rows, sellerId) as (SafeProfileIdRow & { full_name?: string | null; avatar_url?: string | null; created_at?: string | null }) | null;
  return row ? { name: row.full_name ?? null, avatarUrl: row.avatar_url ?? null, joinedAt: row.created_at ?? null } : null;
}
