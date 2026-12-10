import { useFeatureStatus } from "@/hooks/useFeature";
import { usePayoutSetupHireStatus } from "@/hooks/usePayoutSetupHireAllowed";

/**
 * What the You page's payout row (PayoutSlot) and its loading frame (ProfilePageSkeleton) should draw.
 *
 *   - "hidden": setup is not offered and we know it. The switch has answered off (owner ruling 2026-10-23), or the
 *     hire answer is in and this member is not hired yet (owner decision 2026-10-25). Nothing is drawn (FTU-0600).
 *   - "pending": the switch or the hire answer is still loading. The loading frame draws nothing for it, and the
 *     /profile landing's arrival gate waits until it is no longer pending (FTU-0600 / FTU-1412), so no band appears
 *     and then collapses for a member who is not hired yet, and a hired member's row does not pop in after paint.
 *   - "offered": setup is offered; the row shows the real payout state.
 *
 * Same two sources as usePayoutSetupBlock(); that hook reads "not hired" while the hire answer loads, which is right
 * for deciding what to offer but would drop the reserve.
 */
export type PayoutRowState = "hidden" | "pending" | "offered";

export function usePayoutRowState(): PayoutRowState {
  const sw = useFeatureStatus("payout_setup");
  const hire = usePayoutSetupHireStatus();
  if (!sw.settled) return "pending";
  if (!sw.on) return "hidden";
  if (!hire.settled) return "pending";
  return hire.allowed ? "offered" : "hidden";
}
