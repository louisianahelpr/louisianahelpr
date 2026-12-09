/**
 * DEC-200 (fix queue Q1-18): the delivery Helpr's one-time setup fee, for the Deliver tab's first-pay figure and fee
 * line. A delivery Helpr keeps the setup fee (owner 2026-11-20); the fee is taken from the first payout by
 * helpr_task_payout_take_setup_fee once the send is certain. `feeKnown` is false until the fee has loaded, so no figure
 * is shown before then. Lives with the delivery Helpr's code, not in Declutter's (which takes no setup fee from its
 * sellers, buyers or free claimers; src/test/declutterNoIdNoSetupFee.test.ts), like ./deliverIdStep.ts.
 *
 * FTU-1266: a signed-out visitor has no profile, so the member hooks answered "not known" and the guest Deliver page
 * left out the "first one pays $X less" line a new member sees. A guest has never been paid, so their first payout
 * loses the platform's fee too (the same rule as useJobTakeHomeFeeDollars, FTU-1691): the guest gets the platform's
 * fee, known once that read has answered.
 */
import { useAuthReady } from "@/hooks/useAuthReady";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useFirstPayoutFeeCents, useFirstPayoutFeeKnown } from "@/hooks/useFirstPayoutFee";
import { useOnboardingFeeQuery } from "@/hooks/useOnboardingFee";
import "@/lib/i18n/enDeliverFee";

export function useDeliverFirstPayFee(): { feeCents: number; feeKnown: boolean } {
  const feeCents = useFirstPayoutFeeCents();
  const feeKnown = useFirstPayoutFeeKnown();
  // Signed out = auth has answered and there is no user (the same user the member hooks read their profile for).
  const { isReady } = useAuthReady();
  const { user } = useCurrentUser();
  const guest = isReady && !user;
  const platform = useOnboardingFeeQuery(guest);
  if (guest) return { feeCents: platform.data ?? 0, feeKnown: platform.isSuccess };
  return { feeCents, feeKnown };
}
