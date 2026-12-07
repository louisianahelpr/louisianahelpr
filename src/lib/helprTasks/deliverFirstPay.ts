/**
 * DEC-200 (fix queue Q1-18): the delivery Helpr's one-time setup fee, for the Deliver tab's first-pay figure and fee
 * line. A delivery Helpr keeps the setup fee (owner 2026-11-20); the fee is taken from the first payout by
 * helpr_task_payout_take_setup_fee once the send is certain. `feeKnown` is false until the fee has loaded, so no figure
 * is shown before then. Lives with the delivery Helpr's code, not in Declutter's (which takes no setup fee from its
 * sellers, buyers or free claimers; src/test/declutterNoIdNoSetupFee.test.ts), like ./deliverIdStep.ts.
 */
import { useFirstPayoutFeeCents, useFirstPayoutFeeKnown } from "@/hooks/useFirstPayoutFee";
import "@/lib/i18n/enDeliverFee";

export function useDeliverFirstPayFee(): { feeCents: number; feeKnown: boolean } {
  const feeCents = useFirstPayoutFeeCents();
  const feeKnown = useFirstPayoutFeeKnown();
  return { feeCents, feeKnown };
}
