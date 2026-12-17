import type { PayoutAccountStatus } from "@/lib/payoutSetupQueries";

/**
 * Which state the payout card is in, from stripe-connect `status` (fix queue 12-3, Q1-21). One place, so the card
 * never draws two states at once (JOB-328: "Payouts are on" next to "That bank didn't connect").
 *
 *  - ready: payouts on and Stripe wants nothing.
 *  - stripeWantsMore (JOB-328): payouts on for now, but currently_due is not empty; Stripe pauses them at its deadline.
 *  - closedByStripe (JOB-324): Stripe rejected the account (disabled_reason rejected.*). A new one is the only way on.
 *  - underReview (JOB-324): Stripe is reviewing the account. Nothing to press.
 *  - checking: everything is in and Stripe is checking the bank (disabled_reason null or
 *    requirements.pending_verification), or the account is under review. Nothing to press.
 *  - needsMoreInfo: payouts off and the member has something to send Stripe.
 *  - didNotConnect (JOB-331): sent once, and what Stripe wants now is the BANK (external_account). An ID photo or SSN
 *    item after submit is not a bank that failed: that is idCheckDue.
 *  - idCheckDue (JOB-331): sent once, and Stripe asks for an ID item (individual.verification.*, id_number, ssn_last_4).
 */
export type PayoutAccountState = {
  ready: boolean;
  payoutsOn: boolean;
  stripeWantsMore: boolean;
  closedByStripe: boolean;
  underReview: boolean;
  checking: boolean;
  needsMoreInfo: boolean;
  didNotConnect: boolean;
  idCheckDue: boolean;
};

const BANK_ITEM = /^external_account\b/;
const ID_ITEM = /(^|\.)verification\.|(^|\.)id_number$|(^|\.)ssn_last_4$/;

export function payoutAccountState(status: PayoutAccountStatus | null | undefined): PayoutAccountState {
  const connected = !!status?.connected;
  const submitted = !!status?.details_submitted;
  const payoutsOn = connected && !!status?.payouts_enabled;
  const due = status?.requirements?.length ?? 0;
  const reason = status?.disabled_reason ?? null;
  const closedByStripe = connected && !payoutsOn && !!reason && reason.startsWith("rejected.");
  const underReview = connected && !payoutsOn && reason === "under_review";
  const ready = payoutsOn && submitted && due === 0;
  const stripeWantsMore = payoutsOn && submitted && due > 0;
  const checking = underReview || (connected && submitted && !payoutsOn && due === 0 && (reason === null || reason === "requirements.pending_verification"));
  const needsMoreInfo = connected && !payoutsOn && !closedByStripe && !checking;
  const reqs = status?.requirements ?? [];
  const afterSubmit = needsMoreInfo && submitted && due > 0;
  const didNotConnect = afterSubmit && reqs.some((r) => BANK_ITEM.test(r));
  const idCheckDue = afterSubmit && !didNotConnect && reqs.some((r) => ID_ITEM.test(r));
  return { ready, payoutsOn, stripeWantsMore, closedByStripe, underReview, checking, needsMoreInfo, didNotConnect, idCheckDue };
}
