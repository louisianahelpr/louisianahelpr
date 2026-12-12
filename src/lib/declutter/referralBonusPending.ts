/**
 * FTUD-364 (Declutter first-time-user audit 2026-12-11): Declutter never mentioned the referral bonus, so a buyer who
 * joined with a friend's code did not know this purchase counts toward it. True only when the member joined with a
 * code (a referrals row naming them as referred_id) and has not been paid their side of it yet (no 'first_job_bonus'
 * referral_credits row). Both reads are the member's own rows (RLS "Users can read own referrals" / "own credits",
 * 20260311021613). A failed read answers false: the line is a hint, never a promise.
 * The bonus itself is decided server-side (referral_member_has_completed_job: handed over, items above $0).
 * The member is the signed-in session's (read from the client's stored session, no request); signed out answers false.
 */
import { supabase } from "@/integrations/supabase/client";

export async function fetchReferralBonusPending(): Promise<boolean> {
  const { data: session } = await supabase.auth.getSession();
  const userId = session.session?.user?.id;
  if (!userId) return false;
  const [referred, paid] = await Promise.all([
    supabase.from("referrals").select("id").eq("referred_id", userId).limit(1),
    supabase.from("referral_credits").select("id").eq("user_id", userId).eq("reason", "first_job_bonus").limit(1),
  ]);
  if (referred.error || paid.error) return false;
  return (referred.data?.length ?? 0) > 0 && (paid.data?.length ?? 0) === 0;
}
