import { cardHoldSentence, type CardHoldLine } from "@/lib/cardHoldRead";
import { posterPaidDollars, type PosterChargedJob } from "@/lib/posterJobCost";
import { CARD_HOLD_COPY } from "../../../supabase/functions/_shared/cardHoldCopy";
// The paid-amount sentence (formatPriceExact: a sum ACTUALLY SITTING IN ESCROW) lives in PaidAmountLine.
import { PaidAmountLine } from "./PaidAmountLine";
import { bankPendingBody, notHeldBody, type ConfirmState } from "./paymentReturnCopy";
import { UnknownBody } from "./UnknownBody";
import { wordInLang } from "@/lib/i18n/inLang";

/**
 * The sentence under PaymentSuccess's heading, one per confirmation state (split out of PaymentSuccess.tsx for the
 * component-size ratchet, JOB-103/104 audit 12-03).
 *
 * `formatPriceExact`, NOT `formatPrice`. These sentences assert a specific sum of money that is really in escrow
 * ("$X is held securely", "$X was paid and has already been released"). A rounded assertion about a real balance is
 * just a false one: `formatPrice` rounds to the nearest dollar, so a $136.40 escrow read "$136 is held securely" and
 * a $136.60 escrow read "$137". This is a receipt, which is exactly what `formatPriceExact` is for.
 */
export function PaymentReturnBody(props: {
  confirmState: ConfirmState;
  cardHold: CardHoldLine | null;
  escrowAmount: number | null;
  chargedJob: PosterChargedJob | null;
  releasedHoldTitle: string | null;
  alreadyReleased: boolean;
  payingOut: boolean;
  unknownBody: string;
}) {
  const { confirmState, cardHold, escrowAmount, chargedJob, releasedHoldTitle, alreadyReleased, payingOut, unknownBody } = props;
  const isHeld = confirmState === "held";
  if (isHeld && cardHold) return <>{cardHoldSentence(cardHold)}</>;
  if (isHeld) {
    return (
      <PaidAmountLine amount={escrowAmount} paidInAll={chargedJob ? posterPaidDollars(chargedJob) : null} setupFee={chargedJob?.onboarding_fee_amount ?? null} salesTax={chargedJob?.sales_tax_amount ?? null} released={alreadyReleased} payingOut={payingOut} />
    );
  }
  if (confirmState === "checking") return <>{wordInLang("pd.checkingBody", "Hang tight. We're checking this payment against our records.")}</>;
  // JOB-104: a released card hold was never a failed payment.
  if (confirmState === "not_held") return <>{releasedHoldTitle != null ? wordInLang("pd.releasedBody", CARD_HOLD_COPY.released(releasedHoldTitle), { title: releasedHoldTitle }) : notHeldBody()}</>;
  if (confirmState === "bank_pending") return <>{bankPendingBody()}</>;
  if (confirmState === "not_yours") {
    return <>{wordInLang("pd.notYoursBody", "You're signed in to an account that didn't post this job, so its payment isn't shown here. If you posted it, sign in to that account to see it.")}</>;
  }
  // V-296: "Please don't pay again." bold on its own line (UnknownBody).
  return <UnknownBody body={unknownBody} />;
}
