/**
 * FTU-0199 (fix queue 12-03 Q4-30): a job's price on /u is the number Search and the Jobs browse card show for the
 * same job a tap away (searchJobPrice, Q2642): the poster's own job shows their budget, anyone else sees the
 * take-home at their own fee rate. public_profile_by_handle sends the columns it needs (20261205181600).
 */
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useJobTakeHomeFeeDollars } from "@/hooks/useFirstPayoutFee";
import { tierFeePercent } from "@/lib/subscriptionTiers";
import { searchJobPrice } from "@/pages/search/searchJobPrice";
import type { PublicProfile } from "@/lib/profileLink/api";

type ProfileJob = PublicProfile["jobs"][number];

export function useProfileJobPrice(): (job: ProfileJob) => string | null {
  const { user, profile } = useCurrentUser();
  const viewerFee = tierFeePercent(profile?.subscription_tier, profile?.subscription_expires_at ?? null);
  const firstPayoutFee = useJobTakeHomeFeeDollars();
  return (j) => searchJobPrice({
    budget: j.budget == null ? null : Number(j.budget),
    pricing_mode: j.pricing_mode ?? null,
    urgent_fee: j.urgent_fee == null ? null : Number(j.urgent_fee),
    is_group_job: j.is_group_job ?? null,
    helpers_needed: j.helpers_needed ?? null,
    customer_id: j.customer_id ?? null,
    helper_fee_flat_cents: j.helper_fee_flat_cents ?? null,
    helper_fee_percent: j.helper_fee_percent ?? null,
  }, user?.id ?? null, viewerFee, firstPayoutFee);
}
