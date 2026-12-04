import { useFeature } from "@/hooks/useFeature";
import { usePayoutSetupHireStatus } from "@/hooks/usePayoutSetupHireAllowed";

/**
 * What the You page's payout row (PayoutSlot) and its loading frame (ProfilePageSkeleton) should draw.
 *
 *   - "hidden": setup is not offered and we know it. The switch is off (owner ruling 2026-10-23), or the hire answer
 *     is in and this member is not hired yet (owner decision 2026-10-25). Nothing is drawn (FTU-0600).
 *   - "pending": the switch is on but the hire answer is still loading. The row's one-height RESERVE holds the space,
 *     so a hired member's row does not pop in after paint and push the page down (FTU-1412). It offers nothing.
 *   - "offered": setup is offered; the row shows the real payout state.
 *
 * Same two sources as usePayoutSetupBlock(); that hook reads "not hired" while the hire answer loads, which is right
 * for deciding what to offer but would drop the reserve.
 */
export type PayoutRowState = "hidden" | "pending" | "offered";

export function usePayoutRowState(): PayoutRowState {
  const switchOn = useFeature("payout_setup");
  const hire = usePayoutSetupHireStatus();
  if (!switchOn) return "hidden";
  if (!hire.settled) return "pending";
  return hire.allowed ? "offered" : "hidden";
}
