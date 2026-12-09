import { useFirstPayoutFeeCents, useFirstPayoutFeeKnown } from "@/hooks/useFirstPayoutFee";
import { useIdentityCheckStatus } from "@/hooks/useIdentityCheckOn";

/**
 * The one-time setup fee a seller's first Declutter or Shops payout will really lose, in cents, and whether it is due.
 *
 * It mirrors declutter_setup_fee_from_payout_cents: the platform's live onboarding fee while this member has not paid
 * it (useFirstPayoutFeeCents), and only while the identity_check switch is on (the function takes nothing while it is
 * off). `due` is true only once every answer is in (the fee is known, the switch has settled) and a fee is owed, so a
 * surface never names a fee that will not be taken. It is a fee answer, not an ID step: Shops screens read it instead
 * of the ID switch itself (shopsNoIdCheck: Shops asks for no ID, owner 2026-11-20).
 */
export function useSellerSetupFeeDue(): { due: boolean; cents: number } {
  const cents = useFirstPayoutFeeCents();
  const known = useFirstPayoutFeeKnown();
  const idCheck = useIdentityCheckStatus();
  return { due: known && cents > 0 && idCheck.settled && idCheck.on, cents };
}
