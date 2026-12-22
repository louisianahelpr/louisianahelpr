import type { PaymentStatus } from "@/lib/statusLabels";

/**
 * WHAT THE MONEY ON A JOB MEANS FOR ITS CARD — one explicit answer per
 * `jobs.payment_status` value (Q360, audit ME-009 remainder, 2026-09-25).
 *
 * THE DEFECT. Every job card (the poster's My Posts card, the Helpr's My Jobs
 * card, the collapsed status line on both) keyed its state on `jobs.status`
 * alone. The stripe-webhook moves money on a different column: a card's bank
 * dispute (`charge.dispute.created` / `funds_withdrawn`) writes
 * `payment_status = 'chargeback'` and leaves `status` where it was, and a
 * declined card (`payment_intent.payment_failed`) writes `'failed'`. So a job
 * whose money the bank had just taken back still read "Done · paid and closed"
 * to the poster and "Paid out" to the Helpr.
 *
 * THE RULE. `Record<PaymentStatus, …>` over the tuple that
 * `src/test/paymentStatusExhaustive.test.ts` pins to the database CHECK, so a
 * value the database gains is a compile error here, not a silently healthy
 * card. `src/test/cardPaymentStateCoversWebhook.test.tsx` also reads every value
 * the stripe-webhook writes to a job and requires it to land here.
 *
 * Most states need nothing extra on the card, because `jobs.status` already
 * tells the truth for them (held money under an active job, a refund under a
 * cancelled one). Exactly two are MONEY PROBLEMS the job status cannot show,
 * and those are the ones `jobPaymentProblem` returns.
 */
export type CardPaymentState =
  /** No money has landed (never paid, or checkout left unfinished). */
  | "unfunded"
  /** Held by the platform while the work happens. */
  | "held"
  /** Work approved; the Helpr's transfer is queued. */
  | "paying_out"
  /** Paid out to the Helpr. */
  | "paid_out"
  /** Returned to the card. */
  | "refunded"
  /** The authorisation was voided (or is being voided) before any capture. */
  | "voided"
  /** MONEY PROBLEM: the card was declined. */
  | "failed"
  /** MONEY PROBLEM: the card's bank disputed the charge and withdrew the funds. */
  | "chargeback";

export const CARD_PAYMENT_STATE: Record<PaymentStatus, CardPaymentState> = {
  unpaid: "unfunded",
  abandoned: "unfunded",
  escrow: "held",
  payout_pending: "paying_out",
  released: "paid_out",
  refunded: "refunded",
  cancelled: "voided",
  cancelling: "voided",
  failed: "failed",
  chargeback: "chargeback",
  // Q2399: the poster's card is held for the job (charged at the hire): the
  // job status tells the truth, as for escrow, and there is no money problem.
  held: "held",
};

export type JobPaymentProblem = "failed" | "chargeback";

/** The card states that the job status alone would hide. */
export const PAYMENT_PROBLEM_STATES: readonly JobPaymentProblem[] = ["failed", "chargeback"];

/**
 * The money problem a job's card must show, or null.
 *
 * An unknown value (a client older than a new CHECK value) is null — the card
 * falls back to what `jobs.status` says, which is where it was before this
 * existed, never a crash.
 */
export function jobPaymentProblem(paymentStatus: string | null | undefined): JobPaymentProblem | null {
  if (!paymentStatus) return null;
  const state = CARD_PAYMENT_STATE[paymentStatus as PaymentStatus];
  return state === "failed" || state === "chargeback" ? state : null;
}

/**
 * The money problem a job CARD shows — `jobPaymentProblem`, except that a
 * declined card on a cancelled job is not one: nothing was charged and nothing
 * will be, so the job's own "didn't happen" is the whole truth. A chargeback
 * shows whatever the job status: the bank took money back regardless.
 * The collapsed status line and the expanded notice both ask this, so the two
 * halves of one card can never disagree.
 */
export function cardPaymentProblem(job: {
  payment_status?: string | null;
  status?: string | null;
}): JobPaymentProblem | null {
  const problem = jobPaymentProblem(job.payment_status);
  if (problem === "failed" && job.status === "cancelled") return null;
  return problem;
}

/**
 * The words, shared by BOTH parties (never role-based: the poster and the
 * Helpr read the same fact about the same job). `eyebrow` + `detail` are the
 * collapsed status line; `title` + `body` the notice on the expanded card.
 *
 * Every clause is what the server actually does: a chargeback blocks the
 * job's payouts (chargeDisputeCreated writes the block; a paid-out job has its
 * transfer reversed) until the dispute closes; a failed payment is stamped on a
 * job that was still unpaid (paymentIntentPaymentFailed's precondition) and,
 * since Q1970, also on a job whose bank (ACH) payment failed after it was
 * funded, so its words name the payment, never "the card" (Q1977). A failed job
 * is hidden from every browse feed (open_jobs_browse requires escrow /
 * payout_pending / released).
 */
export const PAYMENT_PROBLEM_COPY: Record<
  JobPaymentProblem,
  { eyebrow: string; detail: string; title: string; body: string; money?: string }
> = {
  // Board 145, both sides in one voice (lh-money-escrow review 2026-10-21).
  // Left out (truth rule): the bank's reason and an amount (not on the card's
  // data); "Helpr answers the bank for you" (no code submits evidence); and
  // "the payout goes through automatically if the bank sides with it" (only a
  // clawed-back payout is re-paid automatically; an unpaid one waits on an
  // admin, chargeDisputeClosed.ts). Inquiries also set 'chargeback' without
  // withdrawing money, and a lost dispute leaves it set, so no line says the
  // money was taken or that the bank is still deciding.
  chargeback: {
    eyebrow: "Bank dispute",
    detail: "The card's bank opened a dispute",
    title: "The card's bank opened a dispute",
    body: "The cardholder disputed this charge with their bank.",
    money: "Payouts for this job are on hold because of this dispute.",
  },
  failed: {
    eyebrow: "Payment failed",
    detail: "The payment was declined",
    title: "The payment didn't go through",
    body: "The payment was declined, so this job isn't funded and isn't listed for anyone to see.",
  },
};

/**
 * JOB-477 (Helpr half): "on hold because of this dispute" told the Helpr nothing about whether the money comes. A lost
 * dispute leaves 'chargeback' set, so these words hold before and after the bank decides: held now, what a loss means,
 * and who to ask. No promise of a payout on a win (an unpaid one waits on a person, chargeDisputeClosed.ts).
 */
export const CHARGEBACK_HELPER_MONEY =
  "Your payout for this job is held while the bank decides, and a payout already sent may be taken back. If the bank decides for the cardholder, the payment goes back to them and there's no payment left to pay you from. Message Helpr support with any questions.";

/**
 * JOB-477 (audit 12-03): the poster IS the cardholder, so "The cardholder disputed this charge" gave them no next
 * step. Their own card says who and what they can do. No claim about the bank still deciding (a lost dispute leaves
 * 'chargeback' set, see above). The Helpr's side is CHARGEBACK_HELPER_MONEY.
 */
export const CHARGEBACK_POSTER_BODY =
  "You or your bank disputed this charge. If that was a mistake, you can ask your bank to drop the dispute, or message Helpr support.";

