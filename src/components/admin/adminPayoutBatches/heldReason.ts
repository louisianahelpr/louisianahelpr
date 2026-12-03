/**
 * A held row's `review_reason` in words (AUD31-43). payout_hold_for_review
 * (20261019070737) stores "<category>: <detail>"; the categories are
 * declutter-money's WaitCategory (supabase/functions/declutter-money/index.ts,
 * WAIT_WORDS). An unknown category, or free text (a Shops hold's p_why), is
 * shown as it was written.
 */
const REASON_WORDS: Record<string, string> = {
  rejected: "Stripe rejected the payee's payout account",
  unusable: "The payee's payout account is gone or unusable",
  payee_deleted: "The payee deleted their account",
  mixed_parties: "The order mixes a test account and a real one",
  banned: "The payee is banned",
  data_defect: "The row can't be paid as recorded (a data defect)",
  needs_reconcile: "A transfer may already exist (check Stripe by hand)",
  transfer_failed: "The Stripe transfer failed",
  // Q1931: a Declutter delivery row that used its 12 tries (admin_payouts_held_for_review, 20261102043754).
  gave_up: "Stopped after 12 failed tries. Send it by hand in Stripe, then mark it settled",
};

export function heldReasonWords(reason: string | null): string {
  if (!reason || !reason.trim()) return "No reason recorded";
  const m = /^([a-z_]+)(?::\s*([\s\S]*))?$/.exec(reason.trim());
  const words = m ? REASON_WORDS[m[1]] : undefined;
  if (!m || !words) return reason;
  const detail = (m[2] ?? "").trim();
  // DEC-274 (fix queue 12-03): a seller or manager payout that gave up because the order's charge was refunded or
  // disputed must NEVER be paid by hand (declutter-money pageIfLastTry; lh-money-escrow review of lane J, 3).
  if (m[1] === "gave_up" && /charge is not whole/.test(detail)) {
    return `Stopped after 12 failed tries: the order's charge was refunded or disputed. Do NOT pay it by hand; decide the order first. Detail: ${detail}`;
  }
  return detail ? `${words}. Detail: ${detail}` : `${words}.`;
}

/** SHO-456: the Held for review card's anchor, so the Shops queue can link straight to it (/admin?view=payouts#held-for-review). */
export const HELD_FOR_REVIEW_ID = "held-for-review";
