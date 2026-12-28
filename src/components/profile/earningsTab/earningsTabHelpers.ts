import { payoutDayLabel } from "../../../../supabase/functions/_shared/escrowTiming";
import type { PayoutLedgerRow } from "./types";
import { helperTakeHomeDollars, sumHelperTakeHomeDollars, type HelperEarningsJob } from "@/lib/helperEarnings";
import { type FlatFeeStamp, isGiveawayFixedPayJob } from "@/lib/helprFlatFee";

export const formatCents = (cents: number, currency = "usd") =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: currency.toUpperCase() }).format(cents / 100);

// ─── DATE-RANGE SCOPING (the Money view's range toggle) ─────────────────
//
// The range toggle above the Money view used to gate two cards (the Sunday
// projection and the monthly goal) and NOTHING else — the headline total, the
// tips figure and the job count were always lifetime, so picking "This Year"
// changed literally nothing on screen and picking "This Week" still showed a
// lifetime total under a control labelled "This Week". A range control that
// does not range anything is worse than no control: it states a scope the
// numbers beneath it do not honour.
//
// These two helpers are what make the toggle honest: when a range starts (the
// same Monday, month and year as the Spent half), and which jobs were paid in it.

/** Inclusive lower bound (ms) for a range, or null for "everything". */
export const rangeStartMs = (
  range: "lifetime" | "week" | "month" | "year",
  now: Date = new Date(),
): number | null => {
  if (range === "lifetime") return null;
  if (range === "week") {
    // Week starts MONDAY, as PaymentTab's (removed) spend toggle did. Sunday
    // (getDay() === 0) belongs to the week that began six days earlier.
    const day = now.getDay();
    const start = new Date(now);
    start.setDate(now.getDate() + (day === 0 ? -6 : 1 - day));
    start.setHours(0, 0, 0, 0);
    return start.getTime();
  }
  if (range === "month") return new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  return new Date(now.getFullYear(), 0, 1).getTime();
};

/**
 * Payouts the Helpr has nothing from: never sent (failed, canceled), or taken back and cleared by our team so the pay
 * can be sent again (reversal_cleared). The new payout is its own row, so counting these too counted the pay twice.
 */
const NEVER_KEPT: readonly string[] = ["failed", "canceled", "reversal_cleared"];

/** The day a job's pay goes out when no payout has been sent: the day it is due, then the approval, then the older
 *  columns (get_helper_earnings_export's own order). Pay still waiting past that day (no bank yet) goes out today at
 *  the earliest, so it never falls out of the week, month or year it will be paid in. */
const payDueMs = (job: {
  payment_status?: string | null;
  payout_scheduled_at?: string | null;
  poster_completed_at?: string | null;
  helper_completed_at?: string | null;
  created_at: string;
}, nowMs: number): number => {
  const due = new Date(job.payout_scheduled_at ?? job.poster_completed_at ?? job.helper_completed_at ?? job.created_at).getTime();
  return job.payment_status === "payout_pending" ? Math.max(due, nowMs) : due;
};

/**
 * Earned jobs whose pay falls in a range, with the payouts sent in it (MOQ-09, 12-28): by the day the pay was SENT, as
 * the earnings file dates it, so "This year" and the file agree. A job paid on two days (taken back, then sent again)
 * counts only what was kept of the payouts in the range. `null` (lifetime) passes everything through untouched.
 */
export function paidWithin<
  T extends { id: string; payment_status?: string | null; payout_scheduled_at?: string | null; poster_completed_at?: string | null; helper_completed_at?: string | null; created_at: string },
>(jobs: T[], ledger: readonly PayoutLedgerRow[], sinceMs: number | null, nowMs: number = Date.now()): { jobs: T[]; ledger: readonly PayoutLedgerRow[] } {
  if (sinceMs === null) return { jobs, ledger };
  const sent = ledger.filter((t) => !NEVER_KEPT.includes(t.status));
  const inRange = sent.filter((t) => new Date(t.paid_at ?? t.created_at).getTime() >= sinceMs);
  const hasPayout = new Set(sent.map((t) => t.job_id));
  const keptInRange = transferredByJob(inRange).transferred;
  return {
    jobs: jobs.filter((j) => (hasPayout.has(j.id) ? (keptInRange.get(j.id) ?? 0) > 0 : payDueMs(j, nowMs) >= sinceMs)),
    ledger: inRange,
  };
}

// ─── WHAT COUNTS AS THE HELPER'S MONEY ──────────────────────────────────────
//
// Reported 2026-09-06 by external QA: a helper finished a job, watched the
// poster approve it, opened the Money tab (then "Earnings & Payouts") and read "$0.00 · total earned
// · 0 jobs" — while My Jobs → Done showed the same job at $105 with its proof
// photos. The money was not lost; it was invisible.
//
// `jobs.status` alone cannot answer "is this mine?". A job is `completed` the
// moment the work is signed off, and stays `completed` through a refund and
// through a chargeback. `jobs.payment_status` is the half that says where the
// money went, and these three buckets are the whole vocabulary this screen
// needs. The CHECK constraint on the column (migration 20260824210000) admits
// ten values; `earningsPaymentState.test.ts` reads that migration and fails if
// any of them is left unclassified here, so a new state cannot quietly join
// the "earned" side by default.
//
//   escrow            funded by the poster, work not signed off.
//                     NOT the helper's money yet — it can still be refunded.
//   payout_pending    the poster approved. `auto-release-payment` set
//                     `payout_scheduled_at = now + PAYOUT_HOLD_HOURS` and the
//                     transfer has not fired. OWED, and for that whole window
//                     it sits on the PLATFORM balance — in neither Stripe
//                     bucket the wallet reads, which is exactly why it read
//                     $0.00 in both.
//   released          `release-payout` / `process-scheduled-payouts` created
//                     the Stripe transfer. In the helper's Stripe balance now.
//
// Everything else — unpaid, refunded, cancelled, abandoned, failed,
// chargeback, cancelling — is money that never arrived or went back. None of
// it is earnings, and `refunded`/`chargeback` are reachable on a `completed`
// job (a dispute resolved for the poster, or a card dispute after the fact),
// so the old `status === "completed"` test counted them.

/** Transfer fired: the money is in the helper's Stripe balance. */
const PAID_OUT_PAYMENT_STATUSES = ["released"] as const;

/** Approved and scheduled, but still on the platform's balance. */
export const AWAITING_TRANSFER_PAYMENT_STATUSES = ["payout_pending"] as const;

/** Money the helper has earned: committed to them, whether or not it moved. */
export const EARNED_PAYMENT_STATUSES: readonly string[] = [
  ...AWAITING_TRANSFER_PAYMENT_STATUSES,
  ...PAID_OUT_PAYMENT_STATUSES,
];

/** Money that never arrived, or went back to the poster. Never earnings. */
export const UNEARNED_PAYMENT_STATUSES: readonly string[] = [
  "unpaid",
  "escrow",
  "refunded",
  "cancelled",
  "abandoned",
  "failed",
  "chargeback",
  "cancelling",
  // Q2399: the poster's card is only authorized (held until the hire); nothing was collected.
  "held",
];

type MoneyJob = FlatFeeStamp & { status: string; payment_status?: string | null };

/**
 * Did this job earn the helper money?
 *
 * A NULL `payment_status` on a completed job is treated as earned. Prod holds
 * zero such rows today (every `completed` row is `payout_pending` or
 * `released`), so this branch is purely defensive about legacy history — and
 * the failure it guards against is removing money from a helper's own screen,
 * which is worse than the one it would prevent.
 */
export const isEarnedJob = (job: MoneyJob): boolean =>
  job.status === "completed" &&
  (job.payment_status == null || EARNED_PAYMENT_STATUSES.includes(job.payment_status));

/**
 * Earned, approved, and still waiting on the transfer — the state that has no
 * home in either Stripe balance and so must be stated by us or by nobody.
 */
export const isAwaitingTransfer = (job: MoneyJob): boolean =>
  job.status === "completed" &&
  !!job.payment_status &&
  AWAITING_TRANSFER_PAYMENT_STATUSES.includes(
    job.payment_status as (typeof AWAITING_TRANSFER_PAYMENT_STATUSES)[number],
  );

/**
 * F266a (owner 11-11 ~2:10 PM): the Money page's one stack, "On its way / Waiting for approval / Held in a dispute".
 * Definitions (decided by recommendation, DECISIONS-FOR-OWNER-1111.md "## Builder 3"), all over the Money tab's own
 * read (useProfileEarnings) and priced as comingToYou prices "On its way" (sumHelperTakeHomeDollars, the Helpr's
 * take-home), so the three cannot disagree with the rest of the page:
 *  - Held in a dispute: the poster's payment is still held (payment_status 'escrow') and the job is disputed
 *    (status 'disputed', or an active dispute not resolved yet: reviewWindow.ts's rule).
 *  - Waiting for approval: still held, not in a dispute, the Helpr marked it done (helper_completed_at) and the
 *    poster has not approved it (no poster_completed_at), on a job still under way (in_progress / pending_approval /
 *    accepted). A job sent back for changes (revision_requested) is the Helpr's move until they mark the fix done
 *    (revision_completed_at, create-payment resolve_revision): held in progress until then, waiting for approval after
 *    (MOQ-02, audit 12-27: it was in no line, so the pay vanished from the page).
 * The one-time setup fee comes off "On its way" (comingToYou); these two show the full take-home.
 */
type StackJob = MoneyJob & {
  helper_completed_at?: string | null;
  poster_completed_at?: string | null;
  has_active_dispute?: boolean | null;
  dispute_resolved_at?: string | null;
  revision_requested_at?: string | null;
  revision_completed_at?: string | null;
};
/** The Helpr marked the fix done after the latest ask for it (activityFilters.workIsBackWithHelper's rule). */
const fixIsSent = (j: StackJob): boolean =>
  !!j.revision_completed_at && !(Date.parse(j.revision_requested_at ?? "") > Date.parse(j.revision_completed_at));
export const isHeldInDispute = (j: StackJob): boolean =>
  j.payment_status === "escrow" && (j.status === "disputed" || (j.has_active_dispute === true && !j.dispute_resolved_at));
const AWAITING_SIGN_OFF_JOB_STATUSES: readonly string[] = ["in_progress", "pending_approval", "accepted"];
export const isWaitingForApproval = (j: StackJob): boolean =>
  j.payment_status === "escrow" &&
  !isHeldInDispute(j) &&
  !j.poster_completed_at &&
  (j.status === "revision_requested" ? fixIsSent(j) : !!j.helper_completed_at && AWAITING_SIGN_OFF_JOB_STATUSES.includes(j.status));
/**
 * FTU-1736 (audit 12-16): a Helpr hired and working saw "$0.00 · Nothing on its way yet" while the job card said their
 * pay was held. Held for a job in progress: the poster's payment is held, the Helpr is booked or at work and has not
 * marked it done yet (that is Waiting for approval), or is doing the change the poster asked for, and there is no dispute. Display only; no money moves on it.
 */
export const isHeldInProgress = (j: StackJob): boolean => j.payment_status === "escrow" && !isHeldInDispute(j)
  && !j.poster_completed_at
  && (j.status === "revision_requested" ? !fixIsSent(j) : !j.helper_completed_at && AWAITING_SIGN_OFF_JOB_STATUSES.includes(j.status));
export function moneyStack(
  jobs: readonly (HelperEarningsJob & StackJob)[],
  feeFallbackPercent: number,
): { waitingCents: number; disputeCents: number; inProgressCents: number } {
  const cents = (set: readonly HelperEarningsJob[]) => Math.round(sumHelperTakeHomeDollars(set, feeFallbackPercent, 0) * 100);
  return {
    waitingCents: cents(jobs.filter(isWaitingForApproval)),
    disputeCents: cents(jobs.filter(isHeldInDispute)),
    inProgressCents: cents(jobs.filter(isHeldInProgress)),
  };
}

/**
 * The one-time setup fee (Q753) still to come out of a set of jobs: the fee
 * while any of them awaits its transfer (the server takes it from a payout
 * that has not happened), else 0. A set of settled rows never pays it again,
 * and the giveaway's payout never takes it (owner 2026-10-30).
 */
export const firstPayoutFeeDueFrom = (jobs: readonly MoneyJob[], firstPayoutFeeDollars: number): number =>
  jobs.some((j) => isAwaitingTransfer(j) && !isGiveawayFixedPayJob(j)) ? firstPayoutFeeDollars : 0;

/**
 * Q1272 (8) / Q1273: what a set of earned jobs is worth, where a job already
 * PAID OUT counts what was transferred (payout_transfers.amount_cents, the
 * Helpr's own live rows), not its computed take-home. The one transfer that
 * bore the one-time setup fee therefore reads the fee lower, so "total earned"
 * matches what landed; the rest are computed as before, losing the fee once
 * while it is still owed.
 */
export function earnedDollarsWithLedger(
  jobs: readonly (HelperEarningsJob & MoneyJob & { id: string })[],
  feeFallbackPercent: number,
  firstPayoutFeeDollars: number,
  ledger: LedgerRows,
): number {
  const { transferred } = transferredByJob(ledger);
  const rest = jobs.filter((j) => !transferred.has(j.id));
  const paidOut = jobs.reduce((s, j) => s + (transferred.get(j.id) ?? 0), 0) / 100;
  return paidOut + sumHelperTakeHomeDollars(rest, feeFallbackPercent, firstPayoutFeeDueFrom(rest, firstPayoutFeeDollars));
}

/**
 * Dollars that have really gone out: the transfer ledger alone, so a job still "Coming to you" counts for nothing
 * (JOBS2-40: "You've crossed $1,000" on an account whose page said "$909.00 Coming to you. Add your bank").
 */
export function paidOutDollars(ledger: LedgerRows): number {
  let cents = 0;
  for (const kept of transferredByJob(ledger).transferred.values()) cents += kept;
  return cents / 100;
}

type LedgerRows = readonly (Pick<PayoutLedgerRow, "job_id" | "amount_cents" | "status"> & { metadata?: unknown })[] | null | undefined;

/**
 * The SAME per-job figures earnedDollarsWithLedger sums, for a breakdown that
 * must add up to it (Money > More insights, owner 2026-10-21: the category bars
 * summed to $804 while Earned said $802). Each job is what was transferred, or
 * its computed take-home; `feeOwed` is the one-time setup fee still coming off
 * (once), so sum(byJob) - feeOwed === earnedDollarsWithLedger.
 */
export function earnedByJob(
  jobs: readonly (HelperEarningsJob & MoneyJob & { id: string })[],
  feeFallbackPercent: number,
  firstPayoutFeeDollars: number,
  ledger: LedgerRows,
): { byJob: Map<string, number>; feeOwed: number } {
  const { transferred } = transferredByJob(ledger);
  const byJob = new Map<string, number>();
  for (const j of jobs) byJob.set(j.id, transferred.has(j.id) ? (transferred.get(j.id) ?? 0) / 100 : helperTakeHomeDollars(j, feeFallbackPercent));
  const rest = jobs.filter((j) => !transferred.has(j.id));
  const restSum = rest.reduce((s, j) => s + (byJob.get(j.id) ?? 0), 0);
  const due = firstPayoutFeeDueFrom(rest, firstPayoutFeeDollars);
  // The fee comes off at most what is still owed (netAfterFirstPayoutFee floors at 0).
  return { byJob, feeOwed: Math.min(due, Math.max(0, restSum)) };
}

function transferredByJob(ledger: LedgerRows): { transferred: Map<string, number> } {
  const transferred = new Map<string, number>();
  for (const t of ledger ?? []) {
    if (!t.job_id || NEVER_KEPT.includes(t.status)) continue;
    // A REVERSED row keeps what was not taken back: transferReversed stamps the
    // cumulative metadata.amount_reversed_cents (a crew pro-rata clawback is
    // partial). A won dispute's re-pay is its own paid row. (Second
    // lh-money-escrow review of Q1272: a reversed row used to fall back to
    // the full computed take-home.)
    const reversed = t.status === "reversed"
      ? Math.max(0, Number((t.metadata as { amount_reversed_cents?: number } | null)?.amount_reversed_cents ?? t.amount_cents ?? 0))
      : 0;
    const kept = Math.max(0, Number(t.amount_cents ?? 0) - reversed);
    transferred.set(t.job_id, (transferred.get(t.job_id) ?? 0) + kept);
  }
  return { transferred };
}

/**
 * COMING TO YOU: approved jobs whose transfer has not fired yet
 * (isAwaitingTransfer), at what will land: the Helpr's take-home, less the
 * one-time setup fee while it is still owed (Q753). The Money tab's "Approved —
 * reaches your wallet" line and Home's "Coming to you" tile both read this, so
 * they cannot disagree.
 *
 * `at` is the soonest `payout_scheduled_at` STILL AHEAD of `now` (when the
 * money reaches the Stripe wallet), never a passed one: a row stays
 * payout_pending past its date when the Helpr has no payout account or is on a
 * payout hold (process-scheduled-payouts), and "reaches your wallet Sat, Oct
 * 17" on the 20th is false (lh-money-escrow review, 2026-10-20). `overdue` says
 * some row's date has passed; `severalDates` that the rows arrive on more than
 * one day, so the date is the FIRST arrival, not all of it.
 */
export function comingToYou(
  jobs: readonly (HelperEarningsJob & MoneyJob & { payout_scheduled_at?: string | null })[],
  feeFallbackPercent: number,
  firstPayoutFeeDollars: number,
  now: number = Date.now(),
): { cents: number; at: string | null; overdue: boolean; severalDates: boolean } {
  const releasing = jobs.filter(isAwaitingTransfer);
  const cents = Math.round(
    sumHelperTakeHomeDollars(releasing, feeFallbackPercent, firstPayoutFeeDueFrom(releasing, firstPayoutFeeDollars)) * 100,
  );
  const dated = releasing.map((j) => j.payout_scheduled_at).filter((d): d is string => !!d && Number.isFinite(Date.parse(d)));
  const ahead = dated.filter((d) => Date.parse(d) > now).sort((x, y) => Date.parse(x) - Date.parse(y));
  const days = new Set(dated.map((d) => payoutDayLabel(d)));
  return { cents, at: ahead[0] ?? null, overdue: dated.length > ahead.length, severalDates: days.size > 1 || (dated.length > 0 && dated.length < releasing.length) };
}
